# Backend audit

Audited at commit `32795b7`. **Nothing in `backend/` was changed.** Line numbers refer to that commit.

How it was checked: I copied the backend outside the repo, ran it against a throwaway local Postgres with a fake Firebase, and called every endpoint and socket action. Your real database was never touched. "Seen" below means I watched it happen. The fixes for sections 1, 2 and 3.1 to 3.4 were applied to the copy and tested there. Anything not tested says so.

## Summary

- **The server cannot start from any folder right now**, and no REST endpoint is mounted. Section 1 fixes that.
- Once running, **6 of the 13 socket actions never do anything, yet still answer `{"message": "done"}`**, because errors are swallowed and return values are thrown away.
- **Every PDF upload fails.** The parser works for Word, images and text only.
- **Any signed-in user can overwrite another user's task text and delete their task links.**
- Two things block real use and are not written yet: an endpoint to **list tasks**, and any way to **create recurring tasks or place a task on the schedule**. See section 5.

| Action | Result today |
|---|---|
| `task.create` | Fails on the migrated database (1.5). Works after that |
| `task.update` | Works, except changing `deadline` always errors (2.5) |
| `task.delete` | Works |
| `task.correlate` | Never saves, says done (2.1) |
| `task.uncorrelate` | Works, on anyone's data (3.1) |
| `schedule.move` | Works, but ignores locks, overlaps and the past (2.6) |
| `schedule.lock` | Never locks, says done (2.2) |
| `block.create` | Never saves, says done (2.1) |
| `block.update`, `block.delete` | Never do anything, say done (2.3) |
| `goal.create` | Never saves, says done (2.4) |
| `goal.update`, `goal.delete` | Work, but report failure internally (2.4) |

**Suggested order:** section 1 top to bottom, then 2.0 (makes every other bug visible), then 3, then the rest of 2, then 5.

---

## 1. The server does not start

### 1.1 Imports assume two different root folders

**What.** Some files use `from backend.models import ...`, others use `from util import ...`. The first needs the repo root on the path, the second needs `backend/`.

**Why it matters.** From `backend/` you get `No module named 'backend'`. From the root you get `No module named 'util'`. Putting both on the path is worse: Python loads `models` and `backend.models` as two separate copies, Tortoise only sets up the first, and every query on the second fails. `auth.py` also gets loaded twice and Firebase raises `The default Firebase app already exists`.

**Fix.** Use `backend/` as the only root. `database.py`, the migrations, `.env` and `path/serviceAccountKey.json` already assume it. Search and replace inside `backend/src`:

| Find | Replace |
|---|---|
| `from backend.models` | `from models` |
| `from src` | `from src` |
| `import backend.util.crypto as crypto` (`endpoints/user.py:15`) | `from util import crypto` |
| `import auth` (`dependencies/delete.py:13`) | `from src.dependencies import auth` |

### 1.2 Routers are never mounted and the database is never opened

**What.** `connection.py` creates the app but never calls `include_router`, and nothing calls `Tortoise.init`.

**Why it matters.** Every REST path gives 404. Every query would fail.

**Fix.** In `connection.py`, replace `app = FastAPI()`:

```python
from contextlib import asynccontextmanager
from tortoise.contrib.fastapi import RegisterTortoise
from .database import TORTOISE_ORM
from .endpoints import auth as auth_routes, task as task_routes, user as user_routes


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with RegisterTortoise(app, config=TORTOISE_ORM):
        yield


app = FastAPI(lifespan=lifespan)
app.include_router(auth_routes.router)
app.include_router(user_routes.router)
app.include_router(task_routes.router)
```

### 1.3 Missing dependency

`endpoints/task.py` uses `UploadFile`, which needs `python-multipart`. It is not in `pyproject.toml`, so importing the file raises an error.

```
cd backend
uv add python-multipart
```

### 1.4 Missing environment variable

`util/crypto.py:9` reads `APP_ENCRYPTION_KEY`, but `backend/.env` only has `DATABASE_URL`. Make a key and add it:

```
uv run python -c "import os,base64; print('APP_ENCRYPTION_KEY=' + base64.b64encode(os.urandom(32)).decode())"
```

Back it up. If it is lost, stored LLM keys cannot be read. The PRD calls it `LLM_KEY_MASTER`. Either name is fine, use one.

### 1.5 The migration does not match the models

**What.** Three differences between `0001_initial.py` and the models:

1. `users.onboarding_completed` is missing from the migration.
2. `status` is `varchar(11)`, but the new default `"notscheduled"` has 12 letters.
3. **None of your 11 CHECK constraints exist in the database.** Tortoise does not write SQL for constraints listed inside `CreateModel(options=...)`. I checked the generated SQL and `pg_constraint`: zero.

**Why it matters.** (1) makes `POST /auth/{token}` return 500 for everybody. (2) makes `task.create` fail with `value too long for type character varying(11)`. (3) means the rules you wrote (end after start, deadline tasks need a deadline) are not enforced.

**Fix.** Make the model edits from 1.6, 2.1 and 3.4 first, so one migration covers them all. Then:

```
cd backend
uv run tortoise -c src.database.TORTOISE_ORM makemigrations
```

**Do not run it yet.** If it contains `RemoveConstraint`, it would crash, because that constraint was never created. Open the new file and paste this as the **first** item in `operations`:

```python
        ops.RunSQL(
            """
            ALTER TABLE "tasks" ADD CONSTRAINT "chk_task_estimated_duration" CHECK ("estimated_duration" >= 0);
            ALTER TABLE "tasks" ADD CONSTRAINT "chk_task_actual_duration" CHECK ("actual_duration" IS NULL OR "actual_duration" >= 0);
            ALTER TABLE "tasks" ADD CONSTRAINT "chk_task_subtype_times" CHECK (("subtype" = 'deadline' AND "deadline" IS NOT NULL AND "start" IS NULL AND "end" IS NULL) OR ("subtype" = 'fixed_time' AND "deadline" IS NULL AND "start" IS NOT NULL AND "end" IS NOT NULL AND "end" > "start"));
            ALTER TABLE "task_correlations" ADD CONSTRAINT "chk_task_correlations_different_tasks" CHECK ("task_id_1_id" <> "task_id_2_id");
            ALTER TABLE "task_correlations" ADD CONSTRAINT "chk_task_correlations_min_gap" CHECK ("min_gap_minutes" IS NULL OR "min_gap_minutes" >= 0);
            ALTER TABLE "task_correlations" ADD CONSTRAINT "chk_task_correlations_max_gap" CHECK ("max_gap_minutes" IS NULL OR "max_gap_minutes" >= 0);
            ALTER TABLE "user_tasks" ADD CONSTRAINT "chk_user_task_target_duration" CHECK ("target_duration" IS NULL OR "target_duration" >= 0);
            ALTER TABLE "scheduled_instances" ADD CONSTRAINT "chk_scheduled_instances_one_task" CHECK (("task_id_1_id" IS NULL AND "task_id_2_id" IS NOT NULL) OR ("task_id_1_id" IS NOT NULL AND "task_id_2_id" IS NULL));
            ALTER TABLE "scheduled_instances" ADD CONSTRAINT "chk_scheduled_instances_planned_times" CHECK ("planned_end" > "planned_start");
            ALTER TABLE "scheduled_instances" ADD CONSTRAINT "chk_scheduled_instances_actual_times" CHECK ("actual_end" IS NULL OR "actual_start" IS NOT NULL);
            ALTER TABLE "task_time" ADD CONSTRAINT "chk_task_time_duration" CHECK ("duration" >= 0);
            """
        ),
```

Then `uv run tortoise -c src.database.TORTOISE_ORM migrate`.

This assumes your database was built from `0001` and holds no rows that break a rule. I did not look at your real database. From now on, add constraints in their own `AddConstraint` operation, which does work.

### 1.6 Sign-up fails for email accounts and repeated names

**What.** `endpoints/auth.py:23` takes `username` from the token's `name`. Email and password accounts have no name, and the column is `NOT NULL`. The column is also `unique`.

**Why it matters.** Seen: an email account gets a 500. A second Google user with the same display name gets a 500 and can never sign in.

**Fix.** Display names are not unique, so drop that rule in `models/user.py:22`: `username = fields.CharField(max_length=255)`. In `endpoints/auth.py:23`:

```python
username = uid.get("username") or (uid.get("email") or "user").split("@")[0],
```

The frontend already asks for a name at sign-up and puts it in the token, so new email accounts work either way.

### Run it

```
cd backend
uv run uvicorn src.connection:app --reload --port 8000
```

```
cd frontend
npm install
npm run dev
```

---

## 2. Code that runs but does the wrong thing

### 2.0 Every failure is reported as success. Fix this first

**What.** `_handle_ws_action` (`connection.py:91`) ignores what the handlers return, then always sends `done`. The handlers wrap everything in a bare `except: return False`, so the reason is lost too.

**Why it matters.** This hid most of the bugs below.

**Fix.** Three parts.

1. In `utils/*.py`, delete the `try:` / `except: return False` wrappers. The socket loop already catches exceptions and sends the text back.
2. In `_handle_ws_action`, write `result = await ...` in every branch, and end with:

```python
    if result is None or result is False:
        return {"error": "Nothing was changed. The id does not exist or is not yours."}
    return {"message": "done", "data": result}
```

3. Echo the request id. The frontend already sends one:

```python
            if isinstance(data, dict) and "id" in data:
                res["id"] = data["id"]
```

With `data` in place, `task.create` returns the new id, which the frontend picks up by itself.

Later: `str(e)` can contain a whole database row, user id included. Before going public, send a generic message for anything that is not a `ValueError`, and log the rest.

### 2.1 `block.create` and `task.correlate` never save

**What.** Foreign keys are given a plain id under the wrong name.

**Why it happens.** The fields are called `user_id`, `task_id_1` and so on. Tortoise adds `_id` to get the raw column, so the raw names are `user_id_id` and `task_id_1_id`. `create(user_id=uid)` expects a `User` object. `filter(user_id=uid)` happens to accept both, which makes it confusing.

**Fix.** Use `user_id_id=uid` in `create(...)` in `schedule.py:58` and `user.py:8`, and `task_id_1_id=id1, task_id_2_id=id2` in `tasks.py:101`.

Better long term: rename the fields to `user`, `task_1`, `task_2`, so the raw names become `user_id`, `task_1_id`. That is a column rename, so do it before there is real data. Not tested.

**Your comment at `schedule.py:59`, "Need something for task_id atleast":** no, you need to relax the rule instead. A manual block has no task. In `models/tasks.py:135`, forbid only having both:

```python
CheckConstraint(
    check='"task_id_1_id" IS NULL OR "task_id_2_id" IS NULL',
    name="chk_scheduled_instances_one_task",
),
```

A row with neither is a block. The frontend already reads it that way. When you add calendar sync you will need a `source_type` column (PRD 3.5), because external events also have no task.

Also in `manualBlockCreate`: pass the times through `_parse_dt`, check that end is after start, and return `block.id`.

### 2.2 `schedule.lock` never locks

`schedule.py:38` has two mistakes: `user_id=id` compares the user to the instance id, and the column is `locked`, not `lock`.

```python
return await Scheduled_instances.filter(id=id, user_id_id=uid).update(locked=lock) > 0
```

### 2.3 `block.delete` and `block.update` never work

- `schedule.py:72`: `.delete()` is missing `await`.
- `schedule.py:80`: `**{data}` tries to build a set out of a dict and crashes. It should be `**data`, but that would let the client set any column, `user_id_id` included. Pick the fields.
- Both accept any instance id, so `block.delete` would delete task sessions too.

```python
def _blocks(uid: str, id: int):
    return Scheduled_instances.filter(
        id=id, user_id_id=uid, task_id_1_id__isnull=True, task_id_2_id__isnull=True
    )

async def deleteBlock(token: str, id: int) -> bool:
    uid = auth.get_current_uid(token)
    return await _blocks(uid, id).delete() > 0

async def updateBlock(token: str, id: int, data: dict) -> bool:
    uid = auth.get_current_uid(token)
    updates = {f: _parse_dt(data[f]) for f in ("planned_start", "planned_end") if f in data}
    if "part_description" in data:
        updates["part_description"] = data["part_description"]
    if not updates:
        return False
    return await _blocks(uid, id).update(**updates) > 0
```

### 2.4 Goals

- `user.py:9`: `goals.title` on a dict raises an error. Use `goals["title"]` and `goals.get("description") or ""`.
- `user.py:12, 20, 28`: `.rowcount` does not exist. `create` returns the object, `update` and `delete` return a number. So updating and deleting work, but return `False`. After 2.0 they would show as errors, so fix both together: `return goal.id`, and `return count > 0`.
- `user.py:27`: `**{field: updated}` lets the client change any column. Seen: a user moved a goal to another account with `field: "user_id_id"`. Allow only `{"title", "description"}`.

### 2.5 Task updates

- `tasks.py:54` converts `start` and `end` but not `deadline`, so any deadline change errors with `expected a datetime instance, got 'str'`. Add `"deadline"` to that tuple.
- Setting `status` to `completed` leaves `completed_at` empty. The 30-day cleanup depends on it. Set it in the same update.
- `createTask` has no check for past dates, `updateTask` does. Use the same rule in both.

### 2.6 `schedule.move` ignores every rule

**What.** Seen: it moved a locked item on top of another item, and moved one into last month.

**Your question at `schedule.py:32`, "do we let frontend make sure?":** no. The frontend's copy can be out of date, and the LLM layer will call the same code with no frontend at all. The frontend checks for quick feedback, the backend decides. Before saving:

```python
if instance.locked or instance.status in (Status.IN_PROGRESS, Status.COMPLETED):
    raise ValueError("This item is locked, unlock it first")
if await Scheduled_instances.filter(
    user_id_id=uid, planned_start__lt=new_end, planned_end__gt=new_start
).exclude(id=id).exists():
    raise ValueError("That slot is already taken")
```

For `swap`: exchange the two start times, keep each length, run the same check for both while ignoring each other, and save both inside `in_transaction()`.

### 2.7 Every PDF upload fails

`parser/extract_pdf.py:65` uses `pdfium.PdfObjectType.IMAGE`, which does not exist in pypdfium2 5.15. It runs on every page, so even text-only PDFs crash. With this change the PRD itself parsed to 40,674 characters:

```python
if x.type == pdfium.raw.FPDF_PAGEOBJ_IMAGE:
```

### 2.8 Upload endpoint

- **"Can we await this?"** (`task.py:22`): yes, with `await asyncio.to_thread(service.parse_document, con)`. Without it, one OCR freezes the server for everybody. My first image took 17 seconds, later ones about 2.
- Parser errors are `ValueError`s that nobody catches, so a wrong file type gives a 500. Catch them and raise `HTTPException(422, ...)`.
- It returns `null` and never sets `attachment_status`.
- The whole file is read into memory before the 10 MB check. Check `file.size` first.
- `parser/errors.py` is unused, and would crash if used: `FileTooLarge()` raises `TypeError`, because `ParserFailed.__init__` takes no message. Fix it or delete it.
- `_check_docx` unpacks the file before checking the unpacked size. Move the size check first, or a small zip can fill the memory.

### 2.9 Saving an LLM key always crashes

`endpoints/user.py:105`: `data` is a dict, so `data.key` fails. After that, `.update()` would still save nothing for a first key, because there is no row yet.

```python
key = (data.get("key") or "").strip()
if len(key) < 8:
    raise HTTPException(status_code=422, detail="That does not look like an API key")
await UserLLM.update_or_create(
    user_id_id=uid,
    defaults={"encrypted_key": crypto.encrypt_api_key(key), "key_last4": key[-4:]},
)
return JSONResponse(content={"message": "updated", "key_last4": key[-4:]})
```

See 3.4 for the matching model change.

### 2.10 Socket connection handling

All in `ConnectionManager` and `websocket_endpoint`:

- **Rejected tokens are still registered.** `connect` closes the socket, then carries on and stores it.
- **Closed sockets are never removed.** `disconnect` does not delete from `active`, so it grows forever.
- **Every disconnect prints a traceback**, because it closes a socket that is already closed.
- **One bad message closes the connection**, because `receive_json` sits outside the inner `try`.
- **The one-tab rule is not enforced.** With two tabs, replies to the first one arrive in the second. Reply on `ws`, not through `manager.send(token, ...)`.

```python
    async def connect(self, ws: WebSocket, token: str) -> bool:
        try:
            auth.get_current_uid(token)
        except HTTPException:
            await ws.close(code=1008)
            return False
        await ws.accept()
        self.active[token] = ws
        return True

    def disconnect(self, token: str, ws: WebSocket):
        if self.active.get(token) is ws:
            del self.active[token]


@app.websocket("/ws/{token}")
async def websocket_endpoint(ws: WebSocket, token: str):
    if not await manager.connect(ws, token):
        return
    try:
        while True:
            data = {}
            try:
                data = json.loads(await ws.receive_text())
                res = await _handle_ws_action(token, data)
            except WebSocketDisconnect:
                raise
            except KeyError as e:
                res = {"error": f"Missing field: {e.args[0]}"}
            except Exception as e:
                res = {"error": str(e)}
            if isinstance(data, dict) and "id" in data:
                res["id"] = data["id"]
            await ws.send_json(res)
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(token, ws)
```

**Before the LLM layer:** key `active` by uid, not token: `dict[str, set[WebSocket]]`. A worker that finishes a job knows the user, not their token. It also gives you several tabs for free.

### 2.11 Smaller ones

- `GET /profile` leaves out `onboarding_completed`, and its counts leave out `notscheduled`.
- `DELETE /auth` ignores the result of the Firebase deletion. If that fails, the login survives and the next sign-in creates an empty account.
- FastAPI's 500 page has no CORS headers, so the browser shows any crash as a network error. The real reason is in the uvicorn terminal.
- `allow_origins=["*"]` with `allow_credentials=True` is a risky pair. You do not use cookies, so set it to `False`, and list real origins before deploying.
- The root `package-lock.json` is empty and can be deleted. `backend/README.md` is empty.

---

## 3. Security

### 3.1 One user can change another user's data

| Where | What happens | Fix |
|---|---|---|
| `endpoints/task.py:24` upload | Seen: Bob replaced the text on Ann's task | Filter on `id=id, user_id_id=uid`, return 404 if there is no match |
| `utils/tasks.py:109` uncorrelate | Seen: Bob deleted Ann's link | `.filter(id=id, task_id_1__user_id_id=uid)` |
| `utils/tasks.py:97` correlate | Never checks who owns either task | `.filter(id__in=[id1, id2], user_id_id=uid).count() == 2` |

Rule to keep: every query that takes an id from the client also filters by `uid`.

### 3.2 `PUT /profile` accepts any column

`endpoints/user.py:99` passes the body straight into `.update()`. Seen: it changed `email`. Unknown fields and wrong modes give a 500. Keep a list, like `_UPDATABLE_FIELDS` in `tasks.py`:

```python
_PROFILE_FIELDS = {
    "current_mode", "sleep_window", "preferences", "llm_provider",
    "llm_model", "min_fragment_minutes", "onboarding_completed",
}
```

Convert `current_mode` and `llm_provider` through their enums, and return 422 on `ValueError`.

### 3.3 Expired tokens keep working

`cached_user` stores token to uid with no time limit. Firebase tokens last an hour, but a cached one works until 1000 newer ones push it out, even after the account is deleted from another tab. Store the expiry (`decoded_token["exp"]`) next to the uid, and treat the entry as missing once it has passed. Found by reading, not tested.

### 3.4 LLM keys

- `user_llm` allows many rows per user, but the profile uses `get_or_none`, which crashes if there are two. Make it one row: `fields.OneToOneField("models.User", related_name="llm", ...)`. The PRD wants one row per provider. If you want that, add a `provider` column and make the pair unique.
- `util/cached_key.py` would keep decrypted keys in memory. The PRD rules that out (3.2). It is unused, so delete it.

### 3.5 Tokens in the URL

Your comment explains why the socket does this, and that is a fair choice. For REST it has a cost: uvicorn writes every URL to its log, so working tokens end up in your log files. A header avoids it:

```python
from fastapi.security import HTTPBearer

bearer = HTTPBearer()

def current_uid(cred=Depends(bearer)) -> str:
    return get_current_uid(cred.credentials)
```

If you switch, only `rest()` in `frontend/src/lib/api.ts` has to change. Not tested.

### 3.6 Secrets in local git history

`backend/.env` and `serviceAccountKey.json` are ignored correctly and are **not on GitHub**: the remote only has `main`, which never contained them. But another coding agent saved local snapshots under `refs/agents/...`, and three of those commits include the files. A normal push does not send them. **`git push --mirror` would.** To remove them:

```
git for-each-ref --format="delete %(refname)" refs/agents | git update-ref --stdin
```

That deletes that agent's undo points, so run it only if you do not need them.

---

## 4. Where you differ from the PRD

Update the PRD for the ones you keep, so the two do not drift apart.

| PRD | Your code | My view |
|---|---|---|
| Token in header, first socket message is auth | Token in the URL | Fine for the socket, use a header for REST (3.5) |
| `req` / `res` / `evt` messages with ids | `{action, payload}` and `{message}` or `{error}` | Simpler is fine, but add `id` and `data` (2.0). Use `type: "evt"` for pushes, the frontend already listens for it |
| Several tabs | One tab | Fine for now, but key by uid (2.10) |
| uuid keys | Integers | Fine. Ownership checks matter more, since ids can be guessed |
| Alembic | Tortoise migrations | Fine, mind 1.5 |
| `source_type`, `source_id` | `task_id_1`, `task_id_2` | Good, real foreign keys. You will need `source_type` for calendars |
| `sleep_window_start`, `_end` | One number of hours | **Change it.** "8 hours" does not say when, so a scheduler cannot avoid it |
| `users.timezone` | Missing | **Add it.** The server cannot tell what "7 am daily" or "today" means |
| `anchor_time` is a time | A full datetime | Use a time, together with `timezone` |
| `user_tasks` has name, category, status, progress | Missing | **Add `name` at least.** "Gym" has nowhere to go |
| Goals have dates, colour, status | Title and description | Fine until the calendar overlay |
| `created_at`, `updated_at` everywhere | Missing | Add now, they cannot be filled in later |
| `at_risk`, `fragment_total`, `estimate_source` | Missing | Add with the engine |
| Provider `claude` | `anthropic` | Either, pick one |
| Files go to the LLM | Parsed locally | Good choice: cheaper and works without a key |
| `/schedule?from=&to=` | Returns everything | Add the range before real use |

---

## 5. Missing and essential

Not calendar, subscriptions or LLM, which you said come later. These block testing what already exists. Tell me which ones you want me to write.

**1. `GET /tasks/{token}`.** Your comment in `task.py:26` says tasks will always be in the schedule. But a new task is `notscheduled` and has no instance, so nothing can show it. Until this exists, the frontend keeps its own list in the browser and asks you to type in the database id. When it exists the frontend uses it automatically. Tested:

```python
@router.get("/tasks/{token}")
async def get_tasks(uid: str = Depends(auth.get_current_uid)):
    tasks = await Tasks_type_1.filter(user_id_id=uid).order_by("id")
    iso = lambda value: value.isoformat() if value is not None else None
    return JSONResponse(content={"message": "tasks", "tasks": [
        {
            "id": t.id, "name": t.name, "category": t.category,
            "subtype": t.subtype.value, "deadline": iso(t.deadline),
            "start": iso(t.start), "end": iso(t.end),
            "estimated_duration": t.estimated_duration, "notes": t.notes,
            "status": t.status.value, "attachment_status": t.attachment_status.value,
        } for t in tasks
    ]})
```

**2. Something that puts tasks on the schedule.** Only `block.create` makes instances, so `schedule.move` and `schedule.lock` have nothing else to work on. Smallest step: `schedule.place {task_id, start}`. Next: the greedy packer from PRD 5.6.1, which needs no AI and is the fallback you need anyway.

**3. `usertask.create`, `usertask.update`, `usertask.delete`.** The table and the GET exist, but nothing writes to it. `util/rrule.py` is ready and unused. Add `name` first.

**4. `GET /correlations/{token}`.** Links can be made but never listed, so they cannot be removed after a page refresh.

**5. `GET /health`.** Render needs it.

**6. Tests.** Even one per action would have caught nearly everything in section 2.

### Test data for the schedule

Until number 2 exists, this fills the week so you can try dragging and locking. Sign in once and create a task first, then put your email in and run it on your database:

```sql
INSERT INTO scheduled_instances (user_id_id, task_id_1_id, planned_start, planned_end, status, locked)
SELECT t.user_id_id, t.id, s.day, s.day + interval '90 minutes', 'pending', s.n = 3
FROM (
  SELECT t.id, t.user_id_id FROM tasks t JOIN users u ON u.firebase_uid = t.user_id_id
  WHERE u.email = 'you@example.com' ORDER BY t.id DESC LIMIT 1
) t
CROSS JOIN (
  SELECT n, date_trunc('hour', now()) + n * interval '26 hours' AS day FROM generate_series(1, 5) n
) s;
```

---

## 6. How the frontend deals with the backend as it is

- **It checks every action.** After each one it reads the data again and compares. If the server says `done` and nothing changed, you get a yellow notice saying so.
- **Wire log** (top right, next to "Live") lists every request and reply, with tokens and keys hidden. It can also send any of the 13 actions by hand, with sample payloads.
- **One request at a time**, because replies have no id yet.
- **It skips steps that fail.** If some endpoints are down, the loading screen names them and lets you in anyway.
- It already understands the fixes above (`id`, `data`, `GET /tasks`, pushed `evt` messages), so nothing in it has to change as you make them.
