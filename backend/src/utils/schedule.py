from datetime import datetime, timezone
from typing import Any

from models import Scheduled_instances, Status, Subtype, Tasks_type_1, TaskCorrelation
from src.dependencies import auth

def _parse_dt(value: datetime | str) -> datetime:
    dt = datetime.fromisoformat(value) if isinstance(value, str) else value
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt

async def move(token: str, id: int, new_time: datetime | str) -> bool:
    uid = auth.get_current_uid(token)
    instance = await Scheduled_instances.get_or_none(id=id, user_id=uid)
    if instance is None:
        return False

    duration = instance.planned_end - instance.planned_start
    new_start = _parse_dt(new_time)
    new_end = new_start + duration

    if instance.locked or instance.status in (Status.IN_PROGRESS, Status.COMPLETED):
        raise ValueError("This item is locked, unlock it first")
    
    if await Scheduled_instances.filter(user_id = uid, planned_start__lt = new_end, planned_end__gt = new_start).exclude(id=id).exists():
        raise ValueError("Slot Already taken")

    instance.planned_start = new_start
    instance.planned_end = new_end
    await instance.save(update_fields=["planned_start", "planned_end"])
    return True

async def swap(token: str, id1: int, id2:int):
    #we can only swap if they biggest can be fitted the slot available, or do we let frontend make sure? What is the way?
    #Still need to do this.
    pass

async def lock(token: str, id: int, lock: bool):
    uid = auth.get_current_uid(token)
    i = await Scheduled_instances.filter(id=id, user_id=uid).update(locked = lock)
    return i > 0

def regenerate(token: str):
    auth.get_current_uid(token)
    #We use LLm here to regeenrate a window, to we ask for time?

def retask(token: str, id: int):
    pass
    #Here the id is scheduled instance id

async def manualBlockCreate(token: str, start_time: datetime | str, end_time: datetime | str) -> int:
    uid = auth.get_current_uid(token)
    start = _parse_dt(start_time)
    end = _parse_dt(end_time)
    if end <= start:
        raise ValueError("end_time must be after start_time")
    block = await Scheduled_instances.create(
        user_id=uid,
        planned_start=start,
        planned_end=end,
        part_description="Not be touched, locked time slot",
        locked=True,
    )
    return block.id

async def deleteBlock(token: str, id: int):
    uid = auth.get_current_uid(token)
    i = await Scheduled_instances.filter(id=id, user_id=uid, task_id_1_id__isnull=True, task_id_2_id__isnull=True).delete()
    return i > 0

async def updateBlock(token: str, id: int, data: dict):
    uid = auth.get_current_uid(token)
    #I don't understand the changes here, so will leave this for now.
    i = await Scheduled_instances.filter(id=id, user_id=uid, task_id_1_id__isnull=True, task_id_2_id__isnull=True).update(**data)
    return i > 0