from fastapi.openapi.utils import status_code_ranges
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Body
from fastapi.responses import JSONResponse
from src.dependencies import auth
from models import (
    Goals,
    LLMProvider,
    Modes,
    Scheduled_instances,
    Tasks_type_1,
    User,
    User_tasks, UserLLM,
)
from util import cached_user
from util import crypto
from src.dependencies.delete import delete_user_data

router = APIRouter()

@router.get("/profile")
async def get_user_profile(uid: str = Depends(auth.current_uid)):

    user = await User.get_or_none(firebase_uid=uid)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    recurring_tasks = await User_tasks.filter(
        user_id=uid,
        type__in=[2, 3],
    ).all()

    goals = await Goals.filter(user_id=uid).all()

    scheduled_instances = await Scheduled_instances.filter(user_id=uid).all()
    type_1_task_count = await Tasks_type_1.filter(user_id=uid).count()
    user_llm = await UserLLM.get_or_none(user_id=uid)

    def enum_value(value):
        return value.value if hasattr(value, "value") else value

    def datetime_value(value):
        return value.isoformat() if value is not None else None

    return JSONResponse(
        content={
            "message": "profile",
            "user": {
                "email": user.email,
                "username": user.username,
                "current_mode": enum_value(user.current_mode),
                "sleep_window": user.sleep_window,
                "preferences": user.preferences,
                "llm_provider": enum_value(user.llm_provider),
                "llm_model": user.llm_model,
                "key_last4": user_llm.key_last4 if user_llm else None,
                "min_fragment_minutes": user.min_fragment_minutes,
                "onboarding_completed" : user.onboarding_completed
            },
            "goals": [
                {
                    "id": goal.id,
                    "title": goal.title,
                    "description": goal.description,
                }
                for goal in goals
            ],
            "type_2_3_tasks": [
                {
                    "id": task.id,
                    "type": task.type,
                    "mandatory": task.mandatory,
                    "anchor_time": datetime_value(task.anchor_time),
                    "rrule": task.rrule,
                    "target_duration": task.target_duration,
                    "goal": task.goal,
                }
                for task in recurring_tasks
            ],
            "task_counts": {
                "type_1": type_1_task_count,
                "type_2_3": len(recurring_tasks),
            },
            "scheduled_instances": {
                "total": len(scheduled_instances),
                "pending": sum(instance.status == "pending" for instance in scheduled_instances),
                "in_progress": sum(instance.status == "in_progress" for instance in scheduled_instances),
                "completed": sum(instance.status == "completed" for instance in scheduled_instances),
                "missed": sum(instance.status == "missed" for instance in scheduled_instances),
                "archived": sum(instance.status == "archived" for instance in scheduled_instances),
                "notscheduled": sum(instance.status == "notscheduled" for instance in scheduled_instances),
            },
        },
        status_code=200,
    )

_PROFILE_FIELDS = {
    "current_mode", "sleep_window", "preferences", "llm_provider",
    "llm_model", "min_fragment_minutes", "onboarding_completed",
}

@router.put("/profile")
async def update_user_profile(
    data: dict[str, Any] = Body(...),
    uid: str = Depends(auth.current_uid),
):
    if not data.keys() <= _PROFILE_FIELDS:
        return JSONResponse(content={"message": "Wrong key"}, status_code=403)
    await User.filter(firebase_uid = uid).update(**data)

    return JSONResponse(content={"message": "updated"}, status_code=200)

@router.put("/user/llm-key")
async def update_llm(data: dict[str, Any] = Body(...), uid: str = Depends(auth.current_uid)):
    #key = crypto.encrypt_api_key(data.key)
    key = (data.get("key") or "").strip()
    if len(key) < 8:
        raise HTTPException(status_code=422, detail="Not an API Key")
    encry_key = crypto.encrypt_api_key(key)
    await UserLLM.update_or_create(user_id = uid, defaults={"encrypted_key" : encry_key, "key_last4" : data.key[-4:]},)
    return JSONResponse(content={"message": "updated", "key_last4": key[-4:]})