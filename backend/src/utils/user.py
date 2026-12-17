from models import User, UserLLM, Goals
from src.dependencies import auth

async def createGoals(token: str, goals: dict):
    uid = auth.get_current_uid(token)
    u = await Goals.create(
        user_id = uid,
        title = goals["title"],
        description = goals.get("description")
    )
    return u.id

async def deleteGoals(token: str, id: int):
    uid = auth.get_current_uid(token)
    count = await Goals.filter(id=id, user_id=uid).delete()
    return count > 0

async def updateGoals(token: str, id : int, field: str, updated: str):
    uid = auth.get_current_uid(token)
    #same issue as other update
    count = await Goals.filter(id=id, user_id = uid).update(**{field: updated})
    return count > 0

#Need to write a User perf update function