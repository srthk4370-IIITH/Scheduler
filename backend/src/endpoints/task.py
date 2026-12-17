from fastapi import APIRouter, Depends, UploadFile, File
from fastapi.responses import JSONResponse
from src.dependencies import auth
from typing import List
from src.parser import service
from models import (
    Goals,
    Scheduled_instances,
    Tasks_type_1,
    User_tasks,
)
import asyncio


router = APIRouter()

#First we will register the task then only upload the attachment... else show error
@router.post("/tasks/{token}/{id}/attachments")
async def upload(id: int, files: List[UploadFile] = File(...), uid = Depends(auth.get_current_uid)):
    content = ""
    for file in files: 
        con = await file.read()
        content_ans = await asyncio.to_thread(service.parse_document, con)
        content += content_ans.content + "\n\n\n" #Can we await this?
        #TODO: Send this to the LLM layer with filenames and everything
    await Tasks_type_1.filter(id=id).update(ai_context = content)

#Making this because I don't think we need to get the Type 1 task but only get schedule because Type 1 task must be in the schedule once the user hits schedule.
#PLus we will all the schedule for the User and we are clearing it after 30 days right?
@router.get("/schedule/{token}")
async def get_schedule(uid = Depends(auth.get_current_uid)):
    instances = await Scheduled_instances.filter(user_id = uid).order_by("planned_start")
    def enum_value(value):
        return value.value if hasattr(value, "value") else value

    def datetime_value(value):
        return value.isoformat() if value is not None else None

    return JSONResponse(
        content={
            "message": "schedule",
            "instances": [
                {
                    "id": instance.id,
                    "task_id_1": instance.task_1_id,
                    "task_id_2": instance.task_2_id,
                    "planned_start": datetime_value(instance.planned_start),
                    "planned_end": datetime_value(instance.planned_end),
                    "actual_start": datetime_value(instance.actual_start),
                    "actual_end": datetime_value(instance.actual_end),
                    "part_description": instance.part_description,
                    "fragment_index": instance.fragment_index,
                    "status": enum_value(instance.status),
                    "locked": instance.locked,
                }
                for instance in instances
            ],
        },
        status_code=200,
    )

@router.get("/user-tasks/{token}")
async def get_user_tasks(uid = Depends(auth.get_current_uid)):
    tasks = await User_tasks.filter(user_id=uid).all()

    return JSONResponse(
        content={
            "message": "user_tasks",
            "user_tasks": [
                {
                    "id": task.id,
                    "type": task.type,
                    "mandatory": task.mandatory,
                    "anchor_time": task.anchor_time.isoformat() if task.anchor_time is not None else None,
                    "rrule": task.rrule,
                    "target_duration": task.target_duration,
                    "goal": task.goal,
                }
                for task in tasks
            ],
        },
        status_code=200,
    )

@router.get("/goals/{token}")
async def get_goals(uid = Depends(auth.get_current_uid)):
    goals = await Goals.filter(user_id=uid).order_by("id")

    return JSONResponse(
        content={
            "message": "goals",
            "goals": [
                {
                    "id": goal.id,
                    "title": goal.title,
                    "description": goal.description,
                }
                for goal in goals
            ],
        },
        status_code=200,
    )