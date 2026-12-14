from backend.models import User, UserLLM, Goals
from backend.src.dependencies import auth

async def createGoals(token: str, goals: dict):
    try:
        uid = auth.get_current_uid(token)
        u = await Goals.create(
            user_id = uid,
            title = goals.title,
            description = goals.description
        )
        return u.rowcount > 0
    except:
        return False

async def deleteGoals(token: str, id: int):
    try:
        uid = auth.get_current_uid(token)
        u = await Goals.filter(id=id, user_id=uid).delete()
        return u.rowcount > 0
    except:
        return False

async def  updateGoals(token: str, id : int, field: str, updated: str):
    try:
        uid = auth.get_current_uid(token)
        u = await Goals.filter(id=id, user_id = uid).update(**{field: updated})
        return u.rowcount > 0
    except:
        return False

#Need to write a User perf update function