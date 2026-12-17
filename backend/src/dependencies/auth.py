import firebase_admin
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth, credentials
from util import cached_user

cred = credentials.Certificate("path/serviceAccountKey.json")
firebase_admin.initialize_app(cred)
bearer = HTTPBearer()
def verify(token: str):
    try:
        decoded_token = auth.verify_id_token(token)
        uid = decoded_token['uid']
        email = decoded_token.get("email")
        username = decoded_token.get("name")
        '''
        user = auth.get_user(uid)

        first = (user.metadata.creation_timestamp == user.metadata.last_sign_in_timestamp)

        return {"uid": uid, "first": first}
        '''
        return {"uid": uid, "email": email, "username": username}

    except:
        return {}


def delete_user(uid: str):
    try:
        auth.delete_user(uid)
        return True
    except:
        return False


def get_current_uid(token: str) -> str:
    uid = cached_user.get_uid(token)
    if uid is None:
        data = verify(token)
        if data == {}:
            raise HTTPException(status_code=401, detail="Invalid token")
        uid = data["uid"]
        cached_user.set_uid(token, uid)
    return uid


def current_uid(cred: HTTPAuthorizationCredentials = Depends(bearer)) -> str:
    return get_current_uid(cred.credentials)
