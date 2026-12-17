from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from fastapi.responses import JSONResponse
from src.dependencies import auth
from typing import List
from src.parser import service
from models import (
    Goals,
    Scheduled_instances,
    Tasks_type_1,
    User_tasks,
    Processing
)
import asyncio
from src.parser import validation

router = APIRouter()


def _enum_value(value):
    return value.value if hasattr(value, "value") else value


def _datetime_value(value):
    return value.isoformat() if value is not None else None

#First we will register the task then only upload the attachment... else show error
@router.post("/tasks/{id}/attachments")
async def upload(id: int, files: List[UploadFile] = File(...), uid: str = Depends(auth.current_uid)):
    content = ""
    for file in files:
        if file.size is not None and file.size > validation.limit:
            raise HTTPException(status_code=413, detail = "File size more than 10 Mb")
        
        con = await file.read(validation.limit + 1)
        if len(con) > validation.limit:
            raise HTTPException(status_code=413, detail="File size more than 10Mb")
        
        try:
            content_ans = await asyncio.to_thread(service.parse_document, con)
        except ValueError as e:
            raise HTTPException(status_code=422, detail = str(e))
        content += content_ans.content + "\n\n\n" #Can we await this?
        #TODO: Send this to the LLM layer with filenames and everything
    await Tasks_type_1.filter(id=id, user_id = uid).update(ai_context = content, attachment_status=Processing.COMPLETED)
    return JSONResponse(content={"message": "attachments parsed", "attachment_status": Processing.COMPLETED.value}, status_code=200)

#Making this because I don't think we need to get the Type 1 task but only get schedule because Type 1 task must be in the schedule once the user hits schedule.
#PLus we will all the schedule for the User and we are clearing it after 30 days right?
@router.get("/schedule")
async def get_schedule(uid: str = Depends(auth.current_uid)):
    instances = await Scheduled_instances.filter(user_id = uid).order_by("planned_start")

    return JSONResponse(
        content={
            "message": "schedule",
            "instances": [
                {
                    "id": instance.id,
                    "task_id_1": instance.task_1_id,
                    "task_id_2": instance.task_2_id,
                    "planned_start": _datetime_value(instance.planned_start),
                    "planned_end": _datetime_value(instance.planned_end),
                    "actual_start": _datetime_value(instance.actual_start),
                    "actual_end": _datetime_value(instance.actual_end),
                    "part_description": instance.part_description,
                    "fragment_index": instance.fragment_index,
                    "status": _enum_value(instance.status),
                    "locked": instance.locked,
                }
                for instance in instances
            ],
        },
        status_code=200,
    )

@router.get("/tasks")
async def get_tasks(uid: str = Depends(auth.current_uid)):
    tasks = await Tasks_type_1.filter(user_id=uid).order_by("id")

    return JSONResponse(
        content={
            "message": "tasks",
            "tasks": [
                {
                    "id": task.id,
                    "name": task.name,
                    "category": task.category,
                    "subtype": _enum_value(task.subtype),
                    "deadline": _datetime_value(task.deadline),
                    "start": _datetime_value(task.start),
                    "end": _datetime_value(task.end),
                    "estimated_duration": task.estimated_duration,
                    "notes": task.notes,
                    "status": _enum_value(task.status),
                    "attachment_status": _enum_value(task.attachment_status),
                }
                for task in tasks
            ],
        },
        status_code=200,
    )

@router.get("/user-tasks")
async def get_user_tasks(uid: str = Depends(auth.current_uid)):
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

@router.get("/goals")
async def get_goals(uid: str = Depends(auth.current_uid)):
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