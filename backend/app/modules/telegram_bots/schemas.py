from typing import List, Optional, Literal
from pydantic import BaseModel, Field, field_validator


class UpdateGlobalBotConfigDto(BaseModel):
    token: Optional[str] = None
    isActive: Optional[bool] = None


class TestGlobalBotTokenDto(BaseModel):
    token: Optional[str] = None


class UpdateAccountTgSettingsDto(BaseModel):
    format: Optional[Literal["png", "jpg"]] = None
    language: Optional[Literal["ru", "uz"]] = None
    includeSales: Optional[bool] = None
    includeCalls: Optional[bool] = None
    includeTasks: Optional[bool] = None
    includeLossReasons: Optional[bool] = None
    includeQc: Optional[bool] = None
    includeQcDetails: Optional[bool] = None
    includeAnomalies: Optional[bool] = None


class CreateAllowedUserDto(BaseModel):
    telegramUserId: Optional[str] = None
    username: Optional[str] = None
    displayName: Optional[str] = None

    @field_validator("telegramUserId", "username", "displayName", mode="before")
    @classmethod
    def _strip_empty(cls, v):
        if v is None:
            return None
        s = str(v).strip()
        return s or None


class CreateTopicDto(BaseModel):
    chatId: str
    chatTitle: Optional[str] = None
    threadId: Optional[int] = None
    topicName: str = "General"
    isActive: bool = True


class UpdateTopicDto(BaseModel):
    topicName: Optional[str] = None
    chatTitle: Optional[str] = None
    isActive: Optional[bool] = None


class UpdateGlobalScheduleDto(BaseModel):
    topicId: Optional[int] = None
    sendTime: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    daysOfWeek: Optional[List[int]] = None
    isEnabled: Optional[bool] = None
    timezone: Optional[str] = None

    @field_validator("daysOfWeek")
    @classmethod
    def _validate_days(cls, v):
        if v is None:
            return None
        cleaned = sorted({int(d) for d in v if 1 <= int(d) <= 7})
        return cleaned


class UpsertManagerScheduleDto(BaseModel):
    topicId: Optional[int] = None
    sendTime: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    daysOfWeek: Optional[List[int]] = None
    isEnabled: Optional[bool] = True
    timezone: Optional[str] = None

    @field_validator("daysOfWeek")
    @classmethod
    def _validate_days(cls, v):
        if v is None:
            return None
        cleaned = sorted({int(d) for d in v if 1 <= int(d) <= 7})
        return cleaned


class TestSendDto(BaseModel):
    amoUserId: int
    topicId: Optional[int] = None
    reportDate: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
