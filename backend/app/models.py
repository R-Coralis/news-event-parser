"""请求 / 响应的数据结构。

Pydantic 在这里的作用是"格式合同"：前端传错了，接口直接返回 422，
而不是等代码跑到深处才抛一个莫名其妙的异常。
"""
from pydantic import BaseModel, Field


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    password: str = Field(min_length=6, max_length=64)
    display_name: str | None = Field(default=None, max_length=32)


class LoginIn(BaseModel):
    username: str
    password: str


class TaskCreateIn(BaseModel):
    query_text: str = Field(min_length=2, max_length=500)
    doc_ids: list[int] = Field(min_length=1)
    include_forecast: bool = True


class ReportUpdateIn(BaseModel):
    content_md: str


class EventTimeFixIn(BaseModel):
    time_start: str | None = None
    time_precision: str = "day"
