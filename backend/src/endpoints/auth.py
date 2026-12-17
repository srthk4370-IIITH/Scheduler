from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from src.dependencies import auth
from models import User
from util import cached_user
from src.dependencies.delete import delete_user_data

router = APIRouter()

@router.post("/auth/{token}")
async def verify_session(token: str):
    uid = auth.verify(token)

    if uid == {}:
        raise HTTPException(status_code=401, detail="Invalid token")

    user = await User.get_or_none(firebase_uid=uid["uid"])

    if user is None:
        user = await User.create(
            firebase_uid=uid["uid"],
            email = uid.get("email"),
            username = uid.get("username") or (uid.get("email") or "user").split("@")[0],
        )
        return JSONResponse(content={"message": "auth", "user": {"email": user.email, "username": user.username}, "onboarding_done": False}, status_code=201)
    
    return JSONResponse(content={"message": "auth", "user": {"email": user.email, "username": user.username}, "onboarding_done": user.onboarding_completed}, status_code=200)


@router.delete("/auth/{token}")
async def delete_user(token: str):
    uid = cached_user.get_uid(token)
    if uid is None:
        uid = auth.verify(token)
        if uid == {}:
            raise HTTPException(status_code=401, detail="Invalid token")
        uid = uid["uid"]
        cached_user.set_uid(token, uid)

    success = await delete_user_data(uid)
    if success:
        cached_user.remove_uid(token)

    return JSONResponse(content={"message": "delete", "success": success}, status_code=200 if success else 500)


