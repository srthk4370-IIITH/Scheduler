from collections import OrderedDict

MAX_SIZE = 1000

api_key: OrderedDict[str, str] = OrderedDict()

def get_key(uid: str):
    if uid not in api_key:
        return None
    api_key.move_to_end(uid)
    return api_key[uid]

def set_key(uid: str, key: str):
    api_key[uid] = key
    api_key.move_to_end(uid)
    if len(api_key) > MAX_SIZE:
        api_key.popitem(last=False)

def remove_key(uid: str):
    api_key.pop(uid, None)
