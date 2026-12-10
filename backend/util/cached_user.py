#token_to_uid : dict[str, str] = {}
from collections import OrderedDict

MAX_SIZE = 1000

token_to_uid : OrderedDict[str, str] = OrderedDict()

def get_uid(token: str):
    if token not in token_to_uid:
        return None
    token_to_uid.move_to_end(token)
    return token_to_uid[token]

def set_uid(token:str, uid: str):
    token_to_uid[token] = uid
    token_to_uid.move_to_end(token)
    if len(token_to_uid) > MAX_SIZE:
        token_to_uid.popitem(last=False)

def remove_uid(token: str):
    token_to_uid.pop(token, None)
