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
            await ws.close()
        self.active[token] = ws
    
    async def disconnect(self, token: str):
        ws = self.active[token]
        if not ws:
            print("ISSUE")
        await ws.close()
    
    async def send(self, token: str, con: dict[str, str]):
        webs = self.active.get(token)
        if webs:
            return await webs.send_json(con) 
        #For user the types could be error and message Could there be anything else?.... need to think of LLM Response types asw
        return None

manager = ConnectionManager()

@app.websocket("/ws/{token}")
async def websocket_endpoint(ws:WebSocket, token: str):
    try:
        await manager.connect(ws, token)
        while True:
            data = await ws.receive_json()
            
    except:
        await manager.disconnect(token)