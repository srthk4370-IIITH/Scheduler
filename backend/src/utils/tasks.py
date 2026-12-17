from datetime import datetime, timezone
from typing import Any

from models import Scheduled_instances, Status, Subtype, Tasks_type_1, TaskCorrelation
from src.dependencies import auth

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


def _validate_times(fields: dict[str, Any], now: datetime) -> None:
    """Parse task datetime fields and ensure none are in the past and end > start."""
    for field in ("deadline", "start", "end"):
        if field in fields and fields[field] is not None:
            dt = _parse_dt(fields[field])
            if dt < now:
                raise ValueError(f"{field} cannot be before now")
            fields[field] = dt

    start = fields.get("start")
    end = fields.get("end")
    if start is not None and end is not None and end <= start:
        raise ValueError("end must be after start")


async def createTask(token: str, data: dict[str, Any]) -> int:
    uid = auth.get_current_uid(token)
    now = datetime.now(timezone.utc)

    times: dict[str, Any] = {
        "deadline": data.get("deadline"),
        "start": data.get("start"),
        "end": data.get("end"),
    }
    _validate_times(times, now)

    task = await Tasks_type_1.create(
        user_id=uid,
        name=data["name"],
        category=data["category"],
        subtype=Subtype(data["subtype"]),
        deadline=times["deadline"],
        start=times["start"],
        end=times["end"],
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
    _validate_times(updates, now)

    if "subtype" in updates and updates["subtype"] is not None:
        updates["subtype"] = Subtype(updates["subtype"])
    if "status" in updates and updates["status"] is not None:
        status = Status(updates["status"])
        updates["status"] = status
        updates["completed_at"] = now if status == Status.COMPLETED else None

    updated_count = await Tasks_type_1.filter(
        id=task_id,
        user_id=uid,
    ).update(**updates)

    if updated_count > 0 and any(f in updates for f in _RESCHEDULE_TRIGGER_FIELDS):
        fragments = await Scheduled_instances.filter(
            task_1_id=task_id,
            user_id=uid,
        ).all()
        # TODO: Reschedule fetched fragments via LLM layer when timing/duration changes.
        _ = fragments

    return updated_count > 0


async def deleteTask(token: str, task_id: int) -> bool:
    uid = auth.get_current_uid(token)

    deleted_count = await Tasks_type_1.filter(
        id=task_id,
        user_id=uid,
    ).delete()
    return deleted_count > 0

#Haven't added min max minutes yet
async def correlatetask(token: str, id1: int, id2: int, corr: str, add_or_remove: bool) -> int:
    auth.get_current_uid(token)
    c = await TaskCorrelation.create(
        task_1_id=id1,
        task_2_id=id2,
        correlation_type=corr,
    )
    return c.id


async def uncorrelatetask(token: str, id: int) -> bool:
    uid = auth.get_current_uid(token)
    count = await TaskCorrelation.filter(id=id).delete()
    return count > 0

