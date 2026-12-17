from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials
from src.dependencies import auth
from models import User
from util import cached_user
from src.dependencies.delete import delete_user_data

router = APIRouter()

@router.post("/auth")
async def verify_session(cred: HTTPAuthorizationCredentials = Depends(auth.bearer)):
    uid = auth.verify(cred.credentials)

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


@router.delete("/auth")
async def delete_user(
    uid: str = Depends(auth.current_uid),
    cred: HTTPAuthorizationCredentials = Depends(auth.bearer),
):
    success = await delete_user_data(uid)
    if success:
        cached_user.remove_uid(cred.credentials)

    return JSONResponse(content={"message": "delete", "success": success}, status_code=200 if success else 500)


