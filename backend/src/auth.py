import firebase_admin
from firebase_admin import auth, credentials

cred = credentials.Certificate("path/serviceAccountKey.json")
firebase_admin.initialize_app(cred)
def verify(token: str):
    try:
        decoded_token = auth.verify_id_token(token)
        uid = decoded_token['uid']
        return uid

    except:
        return None
