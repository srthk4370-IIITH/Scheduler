from tortoise import migrations
from tortoise.migrations import operations as ops
import functools
from json import dumps, loads
from models.tasks import Correlation, Processing, Status, Subtype
from models.user import LLMProvider, Modes
from models.util import Provider
from tortoise.fields.base import OnDelete
from tortoise import fields
from tortoise.migrations.constraints import CheckConstraint

class Migration(migrations.Migration):
    initial = True

    operations = [
        ops.CreateModel(
            name='User',
            fields=[
                ('firebase_uid', fields.CharField(primary_key=True, unique=True, db_index=True, max_length=128)),
                ('email', fields.CharField(unique=True, max_length=255)),
                ('username', fields.CharField(unique=True, max_length=255)),
                ('current_mode', fields.CharEnumField(default=Modes.BALANCE, description='LEISURE: leisure\nBALANCE: balance\nATTACK: attack', enum_type=Modes, max_length=7)),
                ('sleep_window', fields.IntField(default=8)),
                ('preferences', fields.JSONField(default=dict, encoder=functools.partial(dumps, separators=(',', ':')), decoder=loads)),
                ('llm_provider', fields.CharEnumField(null=True, description='OPENAI: openai\nANTHROPIC: anthropic\nGEMINI: gemini', enum_type=LLMProvider, max_length=9)),
                ('llm_model', fields.TextField(null=True, unique=False)),
                ('min_fragment_minutes', fields.IntField(default=15)),
            ],
            options={'table': 'users', 'app': 'models', 'pk_attr': 'firebase_uid'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='Goals',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='goals', on_delete=OnDelete.CASCADE)),
                ('title', fields.TextField(unique=False)),
                ('description', fields.TextField(unique=False)),
            ],
            options={'table': 'goals', 'app': 'models', 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='Tasks_type_1',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='tasks', on_delete=OnDelete.CASCADE)),
                ('name', fields.TextField(unique=False)),
                ('category', fields.TextField(unique=False)),
                ('subtype', fields.CharEnumField(description='DEADLINE: deadline\nFIXED: fixed_time', enum_type=Subtype, max_length=10)),
                ('deadline', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('start', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('end', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('estimated_duration', fields.IntField()),
                ('actual_duration', fields.IntField(null=True)),
                ('attachment_status', fields.CharEnumField(default=Processing.NONE, description='NONE: none\nPENDING: pending\nIN_PROGRESS: in_progress\nCOMPLETED: completed', enum_type=Processing, max_length=11)),
                ('ai_context', fields.TextField(null=True, unique=False)),
                ('notes', fields.TextField(null=True, unique=False)),
                ('is_fragmented', fields.BooleanField(default=False)),
                ('status', fields.CharEnumField(default=Status.PENDING, description='PENDING: pending\nIN_PROGRESS: in_progress\nCOMPLETED: completed\nMISSED: missed\nARCHIVED: archived', enum_type=Status, max_length=11)),
                ('completed_at', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
            ],
            options={'table': 'tasks', 'app': 'models', 'constraints': [CheckConstraint(check='"estimated_duration" >= 0', name='chk_task_estimated_duration'), CheckConstraint(check='"actual_duration" IS NULL OR "actual_duration" >= 0', name='chk_task_actual_duration'), CheckConstraint(check='("subtype" = \'deadline\' AND "deadline" IS NOT NULL AND "start" IS NULL AND "end" IS NULL) OR ("subtype" = \'fixed_time\' AND "deadline" IS NULL AND "start" IS NOT NULL AND "end" IS NOT NULL AND "end" > "start")', name='chk_task_subtype_times')], 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='TaskCorrelation',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('task_id_1', fields.ForeignKeyField('models.Tasks_type_1', source_field='task_id_1_id', db_constraint=True, to_field='id', related_name='correlations', on_delete=OnDelete.CASCADE)),
                ('task_id_2', fields.ForeignKeyField('models.Tasks_type_1', source_field='task_id_2_id', db_constraint=True, to_field='id', related_name='correlated_with', on_delete=OnDelete.CASCADE)),
                ('correlation_type', fields.CharEnumField(description='SEQUENTIAL: sequential\nEXCLUSION: exclusion\nGROUPING: grouping', enum_type=Correlation, max_length=10)),
                ('min_gap_minutes', fields.IntField(null=True)),
                ('max_gap_minutes', fields.IntField(null=True)),
            ],
            options={'table': 'task_correlations', 'app': 'models', 'constraints': [CheckConstraint(check='"task_id_1_id" <> "task_id_2_id"', name='chk_task_correlations_different_tasks'), CheckConstraint(check='"min_gap_minutes" IS NULL OR "min_gap_minutes" >= 0', name='chk_task_correlations_min_gap'), CheckConstraint(check='"max_gap_minutes" IS NULL OR "max_gap_minutes" >= 0', name='chk_task_correlations_max_gap')], 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='UserLLM',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='llm', on_delete=OnDelete.CASCADE)),
                ('encrypted_key', fields.TextField(unique=False)),
                ('key_last4', fields.CharField(max_length=4)),
            ],
            options={'table': 'user_llm', 'app': 'models', 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='User_tasks',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='user_tasks', on_delete=OnDelete.CASCADE)),
                ('mandatory', fields.BooleanField(null=True, default=False)),
                ('type', fields.IntField()),
                ('anchor_time', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('rrule', fields.TextField(null=True, unique=False)),
                ('target_duration', fields.IntField(null=True)),
                ('goal', fields.TextField(null=True, unique=False)),
            ],
            options={'table': 'user_tasks', 'app': 'models', 'constraints': [CheckConstraint(check='"target_duration" IS NULL OR "target_duration" >= 0', name='chk_user_task_target_duration')], 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='Scheduled_instances',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='scheduled_instances', on_delete=OnDelete.CASCADE)),
                ('task_id_1', fields.ForeignKeyField('models.Tasks_type_1', source_field='task_id_1_id', null=True, db_constraint=True, to_field='id', related_name='scheduled_instances', on_delete=OnDelete.CASCADE)),
                ('task_id_2', fields.ForeignKeyField('models.User_tasks', source_field='task_id_2_id', null=True, db_constraint=True, to_field='id', related_name='scheduled_instances', on_delete=OnDelete.CASCADE)),
                ('planned_start', fields.DatetimeField(auto_now=False, auto_now_add=False)),
                ('planned_end', fields.DatetimeField(auto_now=False, auto_now_add=False)),
                ('actual_start', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('actual_end', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
                ('part_description', fields.TextField(null=True, unique=False)),
                ('fragment_index', fields.IntField(null=True)),
                ('status', fields.CharEnumField(default=Status.PENDING, description='PENDING: pending\nIN_PROGRESS: in_progress\nCOMPLETED: completed\nMISSED: missed\nARCHIVED: archived', enum_type=Status, max_length=11)),
                ('locked', fields.BooleanField(default=False)),
            ],
            options={'table': 'scheduled_instances', 'app': 'models', 'constraints': [CheckConstraint(check='("task_id_1_id" IS NULL AND "task_id_2_id" IS NOT NULL) OR ("task_id_1_id" IS NOT NULL AND "task_id_2_id" IS NULL)', name='chk_scheduled_instances_one_task'), CheckConstraint(check='"planned_end" > "planned_start"', name='chk_scheduled_instances_planned_times'), CheckConstraint(check='"actual_end" IS NULL OR "actual_start" IS NOT NULL', name='chk_scheduled_instances_actual_times')], 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='calender',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='calender', on_delete=OnDelete.CASCADE)),
                ('provider', fields.CharEnumField(description='GOOGLE: google\nOUTLOOK: outlook', enum_type=Provider, max_length=7)),
                ('access_token', fields.TextField(unique=False)),
                ('refresh_token', fields.TextField(unique=False)),
                ('sync_token', fields.TextField(null=True, unique=False)),
                ('last_synced', fields.DatetimeField(null=True, auto_now=False, auto_now_add=False)),
            ],
            options={'table': 'calenders', 'app': 'models', 'pk_attr': 'id'},
            bases=['Model'],
        ),
        ops.CreateModel(
            name='task_time',
            fields=[
                ('id', fields.IntField(generated=True, primary_key=True, unique=True, db_index=True)),
                ('user_id', fields.ForeignKeyField('models.User', source_field='user_id_id', db_constraint=True, to_field='firebase_uid', related_name='task_time', on_delete=OnDelete.CASCADE)),
                ('scheduled_instance_id', fields.ForeignKeyField('models.Scheduled_instances', source_field='scheduled_instance_id_id', db_constraint=True, to_field='id', related_name='task_time', on_delete=OnDelete.CASCADE)),
                ('duration', fields.IntField()),
            ],
            options={'table': 'task_time', 'app': 'models', 'constraints': [CheckConstraint(check='"duration" >= 0', name='chk_task_time_duration')], 'pk_attr': 'id'},
            bases=['Model'],
        ),
    ]
