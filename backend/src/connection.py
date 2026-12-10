from fastapi import FastAPI
import fastapi
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi import WebSocket, WebSocketDisconnect
from .dependencies import auth
from util import cached_user

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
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