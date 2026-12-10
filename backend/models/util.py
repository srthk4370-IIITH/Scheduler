
from tortoise.models import Model
from tortoise import fields
from enum import Enum
from tortoise.migrations.constraints import CheckConstraint


class Provider(str, Enum):
    GOOGLE = "google"
    OUTLOOK = "outlook"


class calender(Model):
    id = fields.IntField(primary_key=True)
    user_id = fields.ForeignKeyField(
        "models.User",
        related_name="calender",
        on_delete=fields.CASCADE
    )
    provider = fields.CharEnumField(Provider)
    access_token = fields.TextField()
    refresh_token = fields.TextField()
    sync_token = fields.TextField(null=True)
    last_synced = fields.DatetimeField(null=True)

    class Meta:
        table = "calenders"


class task_time(Model):
    id = fields.IntField(primary_key=True)
    user_id = fields.ForeignKeyField(
        "models.User",
        related_name="task_time",
        on_delete=fields.CASCADE
    )
    scheduled_instance_id = fields.ForeignKeyField(
        "models.Scheduled_instances",
        related_name="task_time",
        on_delete=fields.CASCADE
    )
    duration = fields.IntField()

    class Meta:
        table = "task_time"
        constraints = [
            CheckConstraint(
                check='"duration" >= 0',
                name="chk_task_time_duration"
            )
        ]


# Other tables will be added later, these are the important ones.
