from datetime import datetime, timezone
from typing import Any

from backend.models import Scheduled_instances, Status, Subtype, Tasks_type_1, TaskCorrelation
from backend.src.dependencies import auth

_UPDATABLE_FIELDS = {
    "name",
    "category",
    "subtype",
    "deadline",
    "start",
    "end",
    "estimated_duration",
    "notes",
    "status",
}

_RESCHEDULE_TRIGGER_FIELDS = {"deadline", "start", "end", "estimated_duration"}


def _parse_dt(value: datetime | str) -> datetime:
    dt = datetime.fromisoformat(value) if isinstance(value, str) else value
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


async def createTask(token: str, data: dict[str, Any]) -> int:
    uid = auth.get_current_uid(token)

    task = await Tasks_type_1.create(
        user_id_id=uid,
        name=data["name"],
        category=data["category"],
        subtype=Subtype(data["subtype"]),
        deadline=data.get("deadline"),
        start=data.get("start"),
        end=data.get("end"),
        estimated_duration=data["estimated_duration"],
        notes=data.get("notes"),
    )
    return task.id


async def updateTask(token: str, task_id: int, data: dict[str, Any]) -> bool:
    uid = auth.get_current_uid(token)

    updates = {k: v for k, v in data.items() if k in _UPDATABLE_FIELDS}
    if not updates:
        return False

    now = datetime.now(timezone.utc)
    for field in ("start", "end"):
        if field in updates and updates[field] is not None:
            dt = _parse_dt(updates[field])
            if dt < now:
                raise ValueError(f"{field} cannot be before now")
            updates[field] = dt

    if "start" in updates and "end" in updates:
        if updates["start"] is not None and updates["end"] is not None:
            if updates["end"] <= updates["start"]:
                raise ValueError("end must be after start")

    if "subtype" in updates and updates["subtype"] is not None:
        updates["subtype"] = Subtype(updates["subtype"])
    if "status" in updates and updates["status"] is not None:
        updates["status"] = Status(updates["status"])

    updated_count = await Tasks_type_1.filter(
        id=task_id,
        user_id_id=uid,
    ).update(**updates)

    if updated_count > 0 and any(f in updates for f in _RESCHEDULE_TRIGGER_FIELDS):
        fragments = await Scheduled_instances.filter(
            task_id_1_id=task_id,
            user_id_id=uid,
        ).all()
        # TODO: Reschedule fetched fragments via LLM layer when timing/duration changes.
        _ = fragments

    return updated_count > 0


async def deleteTask(token: str, task_id: int) -> bool:
    uid = auth.get_current_uid(token)

    deleted_count = await Tasks_type_1.filter(
        id=task_id,
        user_id_id=uid,
    ).delete()
    return deleted_count > 0

#Haven't added min max minutes yet
async def correlatetask(token: str, id1: int, id2: int, corr: str, add_or_remove: bool):
    try:
        auth.get_current_uid(token)
        c = await TaskCorrelation.create(
            task_id_1 = id1,
            task_id_2 = id2,
            correlation_type = corr,
        )
        return c.id
    except:
        return -1

async def uncorrelatetask(token: str, id: int):
    try:
        auth.get_current_uid(token)
        count = await TaskCorrelation.filter(id=id).delete()
        return count
    except:
        return -1

