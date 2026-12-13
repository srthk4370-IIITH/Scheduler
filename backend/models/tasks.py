
from tortoise.models import Model
from tortoise import fields
from tortoise.migrations.constraints import CheckConstraint
from enum import Enum


class Subtype(str, Enum):
    DEADLINE = "deadline"
    FIXED = "fixed_time"


class Processing(str, Enum):
    NONE = "none"
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class Status(str, Enum):
    NOT_SCHEDULED = "notscheduled"
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    MISSED = "missed"
    ARCHIVED = "archived"


class Tasks_type_1(Model):
    id = fields.IntField(pk=True)
    user_id = fields.ForeignKeyField(
        "models.User",
        related_name="tasks",
        on_delete=fields.CASCADE
    )
    name = fields.TextField()
    category = fields.TextField()
    subtype = fields.CharEnumField(Subtype)
    deadline = fields.DatetimeField(null=True)
    start = fields.DatetimeField(null=True)
    end = fields.DatetimeField(null=True)
    estimated_duration = fields.IntField()
    actual_duration = fields.IntField(null=True)
    attachment_status = fields.CharEnumField(
        Processing,
        default=Processing.NONE
    )
    ai_context = fields.TextField(null=True)
    notes = fields.TextField(null=True)
    is_fragmented = fields.BooleanField(default=False)
    status = fields.CharEnumField(Status, default=Status.NOT_SCHEDULED)
    completed_at = fields.DatetimeField(null=True)

    class Meta:
        table = "tasks"
        constraints = [
            CheckConstraint(
                check='"estimated_duration" >= 0',
                name="chk_task_estimated_duration"
            ),
            CheckConstraint(
                check='"actual_duration" IS NULL OR "actual_duration" >= 0',
                name="chk_task_actual_duration"
            ),
            CheckConstraint(
                check=(
                    '("subtype" = \'deadline\' AND "deadline" IS NOT NULL '
                    'AND "start" IS NULL AND "end" IS NULL) OR '
                    '("subtype" = \'fixed_time\' AND "deadline" IS NULL '
                    'AND "start" IS NOT NULL AND "end" IS NOT NULL '
                    'AND "end" > "start")'
                ),
                name="chk_task_subtype_times"
            )
        ]


class User_tasks(Model):
    id = fields.IntField(primary_key=True)
    user_id = fields.ForeignKeyField(
        "models.User",
        related_name="user_tasks",
        on_delete=fields.CASCADE
    )
    mandatory = fields.BooleanField(default=False, null=True)
    type = fields.IntField()
    anchor_time = fields.DatetimeField(null=True)
    rrule = fields.TextField(null=True)
    target_duration = fields.IntField(null=True)
    goal = fields.TextField(null=True)

    class Meta:
        table = "user_tasks"
        constraints = [
            CheckConstraint(
                check='"target_duration" IS NULL OR "target_duration" >= 0',
                name="chk_user_task_target_duration"
            )
        ]


class Scheduled_instances(Model):
    id = fields.IntField(primary_key=True)
    user_id = fields.ForeignKeyField(
        "models.User",
        related_name="scheduled_instances",
        on_delete=fields.CASCADE
    )
    task_id_1 = fields.ForeignKeyField(
        "models.Tasks_type_1",
        related_name="scheduled_instances",
        on_delete=fields.CASCADE,
        null=True
    )
    task_id_2 = fields.ForeignKeyField(
        "models.User_tasks",
        related_name="scheduled_instances",
        on_delete=fields.CASCADE,
        null=True
    )
    planned_start = fields.DatetimeField()
    planned_end = fields.DatetimeField()
    actual_start = fields.DatetimeField(null=True)
    actual_end = fields.DatetimeField(null=True)
    part_description = fields.TextField(null=True)
    fragment_index = fields.IntField(null=True)
    status = fields.CharEnumField(Status, default=Status.PENDING)
    locked = fields.BooleanField(default=False)

    class Meta:
        table = "scheduled_instances"
        constraints = [
            CheckConstraint(
                check=(
                    '("task_id_1_id" IS NULL AND "task_id_2_id" IS NOT NULL) '
                    'OR ("task_id_1_id" IS NOT NULL AND "task_id_2_id" IS NULL)'
                ),
                name="chk_scheduled_instances_one_task"
            ),
            CheckConstraint(
                check='"planned_end" > "planned_start"',
                name="chk_scheduled_instances_planned_times"
            ),
            CheckConstraint(
                check='"actual_end" IS NULL OR "actual_start" IS NOT NULL',
                name="chk_scheduled_instances_actual_times"
            )
        ]


class Correlation(str, Enum):
    SEQUENTIAL = "sequential"
    EXCLUSION = "exclusion"
    GROUPING = "grouping"


class TaskCorrelation(Model):
    id = fields.IntField(primary_key=True)
    task_id_1 = fields.ForeignKeyField(
        "models.Tasks_type_1",
        related_name="correlations",
        on_delete=fields.CASCADE
    )
    task_id_2 = fields.ForeignKeyField(
        "models.Tasks_type_1",
        related_name="correlated_with",
        on_delete=fields.CASCADE
    )
    correlation_type = fields.CharEnumField(Correlation)
    min_gap_minutes = fields.IntField(null=True)
    max_gap_minutes = fields.IntField(null=True)

    class Meta:
        table = "task_correlations"
        constraints = [
            CheckConstraint(
                check='"task_id_1_id" <> "task_id_2_id"',
                name="chk_task_correlations_different_tasks"
            ),
            CheckConstraint(
                check='"min_gap_minutes" IS NULL OR "min_gap_minutes" >= 0',
                name="chk_task_correlations_min_gap"
            ),
            CheckConstraint(
                check='"max_gap_minutes" IS NULL OR "max_gap_minutes" >= 0',
                name="chk_task_correlations_max_gap"
            )
        ]
