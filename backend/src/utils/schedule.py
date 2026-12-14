from datetime import datetime, timezone
from typing import Any

from backend.models import Scheduled_instances, Status, Subtype, Tasks_type_1, TaskCorrelation
from backend.src.dependencies import auth

def _parse_dt(value: datetime | str) -> datetime:
    dt = datetime.fromisoformat(value) if isinstance(value, str) else value
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt

async def move(token: str, id: int, new_time: datetime | str) -> bool:
    try:
        uid = auth.get_current_uid(token)
        instance = await Scheduled_instances.get_or_none(id=id, user_id_id=uid)
        if instance is None:
            return False

        duration = instance.planned_end - instance.planned_start
        new_start = _parse_dt(new_time)
        new_end = new_start + duration

        instance.planned_start = new_start
        instance.planned_end = new_end
        await instance.save(update_fields=["planned_start", "planned_end"])
        return True
    except:
        return False

async def swap(token: str, id1: int, id2:int):
    #we can only swap if they biggest can be fitted the slot available, or do we let frontend make sure? What is the way?
    pass

async def lock(token: str, id: int, lock: bool):
    try:
        uid = auth.get_current_uid(token)
        i = await Scheduled_instances.filter(id=id, user_id=id).update(lock = lock)
        return i > 0
    except:
        return False

def regenerate(token: str):
    try:
        auth.get_current_uid(token)
        #We use LLm here to regeenrate a window, to we ask for time?
    except:
        return False

def retask(token: str, id: int):
    pass
    #Here the id is scheduled instance id

async def manualBlockCreate(token: str, start_time, end_time):
    try:
        uid = auth.get_current_uid(token)
        await Scheduled_instances.create(
            user_id = uid,
            #Need something for task_id atleast,
            planned_start = start_time,
            planned_end = end_time,
            part_description = "Not be touched, locked time slot",
            locked = True
        )
        return True
    except:
        return False

async def deleteBlock(token: str, id: int):
    try:
        uid = auth.get_current_uid(token)
        i = Scheduled_instances.filter(id=id, user_id=uid).delete()
        return i > 0
    except:
        return False

async def updateBlock(token: str, id: int, data: dict):
    try:
        uid = auth.get_current_uid(token)
        i = await Scheduled_instances.filter(id=id, user_id=uid).update(**{data})
        return i > 0
    except:
        return False