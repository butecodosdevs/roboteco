"""Pydantic v2 request bodies. Responses are plain dicts from the application layer,
because they are already in the shape the page renders and a second model would only
be a place for the two to disagree.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class AnswerBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement_id: int = Field(ge=1, le=62)
    answer: int = Field(ge=1, le=4)
    duration_ms: int = Field(ge=0, le=60 * 60 * 1000)
