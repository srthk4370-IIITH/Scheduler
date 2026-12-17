from fastapi import HTTPException, status
from models import (
    Goals,
    Scheduled_instances,
    TaskCorrelation,
    Tasks_type_1,
    User,
    UserLLM,
    User_tasks,
    calender,
    task_time,
)
from tortoise.transactions import in_transaction
from src.dependencies import auth
import asyncio


async def delete_user_data(uid: str) -> bool:
    try:
        async with in_transaction() as connection:
            task_ids = await Tasks_type_1.filter(user_id=uid).using_db(
                connection
            ).values_list("id", flat=True)

            await task_time.filter(user_id=uid).using_db(connection).delete()
            await Scheduled_instances.filter(user_id=uid).using_db(
                connection
            ).delete()

            if task_ids:
                await TaskCorrelation.filter(
                    task_1_id__in=task_ids
                ).using_db(connection).delete()
                await TaskCorrelation.filter(
                    task_2_id__in=task_ids
                ).using_db(connection).delete()

            await Tasks_type_1.filter(user_id=uid).using_db(connection).delete()
            await User_tasks.filter(user_id=uid).using_db(connection).delete()
            await Goals.filter(user_id=uid).using_db(connection).delete()
            await UserLLM.filter(user_id=uid).using_db(connection).delete()
            await calender.filter(user_id=uid).using_db(connection).delete()
            await User.filter(firebase_uid=uid).using_db(connection).delete()
            result = await asyncio.to_thread(auth.delete_user, uid)
            if not result:
                raise RuntimeError("Could't detail")
        return True
    except Exception as e:
        return False
