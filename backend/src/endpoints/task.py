from fastapi import APIRouter, HTTPExcpetion, Depends
from fastapi.responses import JSONResponse
from backend.src.dependencies import auth
from typing import Any

router = APIRouter()

@router.post("/tasks/{id}/attachments")
async def upload(id: int, uid = Depends(auth.get_current_uid)):
    pass

