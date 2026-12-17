
from tortoise.models import Model
from tortoise import fields
from enum import Enum


class Modes(str, Enum):
    LEISURE = "leisure"
    BALANCE = "balance"
    ATTACK = "attack"


class LLMProvider(str, Enum):
    OPENAI = "openai"
    ANTHROPIC = "anthropic"
    GEMINI = "gemini"


class User(Model):
    firebase_uid = fields.CharField(max_length=128, primary_key=True)
    email = fields.CharField(max_length=255, unique=True)
    username = fields.CharField(max_length=255, unique=True)
    current_mode = fields.CharEnumField(Modes, default=Modes.BALANCE)
    sleep_window = fields.IntField(default=8)
    preferences = fields.JSONField(default=dict)
    llm_provider = fields.CharEnumField(LLMProvider, null=True)
    llm_model = fields.TextField(null=True)
    min_fragment_minutes = fields.IntField(default=15)
    onboarding_completed = fields.BooleanField(default=False)
    timezone = fields.CharField(null = True)
    llm: fields.ReverseRelation["UserLLM"]

    class Meta:
        table = "users"


class UserLLM(Model):
    id = fields.IntField(primary_key=True)
    user = fields.OneToOneField(
        "models.User",
        related_name="llm",
        on_delete=fields.CASCADE
    )
    encrypted_key = fields.TextField()
    key_last4 = fields.CharField(max_length=4)

    class Meta:
        table = "user_llm"


class Goals(Model):
    id = fields.IntField(primary_key=True)
    user = fields.ForeignKeyField(
        "models.User",
        related_name="goals",
        on_delete=fields.CASCADE
    )
    title = fields.TextField()
    description = fields.TextField()

    class Meta:
        table = "goals"
