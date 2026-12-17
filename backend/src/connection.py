from fastapi import FastAPI
from contextlib import asynccontextmanager
from tortoise.contrib.fastapi import RegisterTortoise
from .database import TORTOISE_ORM
from .endpoints import auth as auth_routes, task as task_routes, user as user_routes
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi import WebSocket, WebSocketDisconnect
from .dependencies import auth
from .utils import schedule, tasks, user
from util import cached_user

@asynccontextmanager
async def lifespan(app: FastAPI):
    async with RegisterTortoise(app, config=TORTOISE_ORM):
        yield

app = FastAPI(lifespan=lifespan)
app.include_router(auth_routes.router)
app.include_router(user_routes.router)
app.include_router(task_routes.router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

import logging

@app.exception_handler(Exception)
async def unhandled_exception_handler(request, exc):
    logging.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

#Some changes to Websocket Protocol ... client will join /ws/{token} auth done once and persisits till the connection persists
#No two tabs allowed for now for ease of building, we will see later
#We cannot give uid of clients for safety purposes, that is why we are doing one auth and persisting it
#ConnectionManager is going to be re-written to manage the connection and it will be used to have full control over the protocol.

'''
class ConnectionManager:
    def __init__(self):
        self.active: dict[str, WebSocket] = {} #Here str is uid

    async def connect(self, websocket: WebSocket, token: str):
        uid = auth.verify(token)
        if uid is None:
            raise fastapi.HTTPException(status_code=401, detail="Invalid token")
        self.active[uid] = websocket
        cached_user.set_uid(token, uid)

    def disconnect(self, token: str):
        uid = cached_user.get_uid(token)
        if uid:
            self.active.pop(uid, None)
            cached_user.remove_uid(token)

    async def send(self, uid: str, message: str, type: str = "message"):
        webs = self.active.get(uid)
        if webs:
            return await webs.send_json(JSONResponse(content={"type": type, "message": message}), status_code=200) 
        #For user the types could be error and message Could there be anything else?.... need to think of LLM Response types asw
        return None

manager = ConnectionManager()
@app.websocket("/ws/{token}")
async def websocket_endpoint(websocket: WebSocket, token: str):
    await websocket.accept()
    try:
        await manager.connect(websocket, token)
        while True:
            data = await websocket.receive_text()
            # Here you can handle the received data as needed
            # For example, you can send a response back to the client
            print(data)
    except WebSocketDisconnect:
        manager.disconnect(token)'''

class ConnectionManager:
    def __init__(self):
        self.active: dict[str, WebSocket] = {} #str is token only
    
    async def connect(self, ws: WebSocket, token: str):
        try:
            auth.get_current_uid(token)
            await ws.accept()
        except:
            await ws.close(code=1008)
            return -1
        self.active[token] = ws
    
    async def disconnect(self, token: str):
        ws = self.active[token]
        if not ws:
            print("ISSUE")
        self.active.popitem(token)
    
    async def send(self, token: str, con: dict):
        webs = self.active.get(token)
        if webs:
            return await webs.send_json(con) 
        #For user the types could be error and message Could there be anything else?.... need to think of LLM Response types asw
        return None

manager = ConnectionManager()

async def _handle_ws_action(token: str, data: dict):
    action = data.get("action")
    payload = data.get("payload") or {}

    if action == "task.create":
        result = await tasks.createTask(token, payload)
        msg = "Task created"
    elif action == "task.update":
        result = await tasks.updateTask(token, payload["id"], payload)
        msg = "Task updated"
    elif action == "task.delete":
        result = await tasks.deleteTask(token, payload["id"])
        msg = "Task deleted"
    elif action == "task.correlate":
        result = await tasks.correlatetask(
            token,
            payload["id1"],
            payload["id2"],
            payload["corr"],
            payload.get("add_or_remove", True),
        )
        msg = "Tasks correlated"
    elif action == "task.uncorrelate":
        result = await tasks.uncorrelatetask(token, payload["id"])
        msg = "Correlation removed"
    elif action == "schedule.move":
        result = await schedule.move(token, payload["id"], payload["new_time"])
        msg = "Schedule item moved"
    elif action == "schedule.lock":
        result = await schedule.lock(token, payload["id"], payload["lock"])
        msg = "Schedule item locked" if payload["lock"] else "Schedule item unlocked"
    elif action == "block.create":
        result = await schedule.manualBlockCreate(token, payload["start_time"], payload["end_time"])
        msg = "Block created"
    elif action == "block.delete":
        result = await schedule.deleteBlock(token, payload["id"])
        msg = "Block deleted"
    elif action == "block.update":
        result = await schedule.updateBlock(token, payload["id"], payload["data"])
        msg = "Block updated"
    elif action == "goal.create":
        result = await user.createGoals(token, payload)
        msg = "Goal created"
    elif action == "goal.delete":
        result = await user.deleteGoals(token, payload["id"])
        msg = "Goal deleted"
    elif action == "goal.update":
        result = await user.updateGoals(token, payload["id"], payload["field"], payload["updated"])
        msg = "Goal updated"
    else:
        return {"error": f"Unknown action: {action}"}

    if result is None or result is False:
        return {"error": f"Failed to {action}: the id does not exist or is not yours."}
    return {"message": msg, "data": result}


@app.websocket("/ws/{token}")
async def websocket_endpoint(ws:WebSocket, token: str):
    try:
        await manager.connect(ws, token)
        while True:
            data = await ws.receive_json()
            try:
                res = await _handle_ws_action(token, data)
            except KeyError as e:
                res = {"error": f"Missing field: {e.args[0]}"}
            except Exception as e:
                res = {"error": str(e)}
            if isinstance(data, dict) and "id" in data:
                res["id"] = data["id"]
            await manager.send(token, res)

    except WebSocketDisconnect:
        await manager.disconnect(token)
    except:
        await manager.disconnect(token)