import os
from dotenv import load_dotenv
from tortoise import Tortoise

load_dotenv()

TORTOISE_ORM = {
    "connections": {
        "default": os.environ["DATABASE_URL"],
    },
    "apps": {
        "models": {
            "models": ["models"],
            "default_connection": "default",
            "migrations": "models.migrations",
        }
    },
    "use_tz": True,
    "timezone": "UTC",
}