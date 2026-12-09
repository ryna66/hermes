from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


def java_length(value: str) -> int:
    # Java and browser string lengths count UTF-16 units.
    return len(value.encode("utf-16-le")) // 2

Category = Literal[
    "WATER_SANITATION", "HEALTH", "EDUCATION", "AGRICULTURE",
    "ENVIRONMENT", "INFRASTRUCTURE", "OTHER",
]


class ConfidenceResponse(BaseModel):
    confidence: float = Field(ge=0, le=1)


class HealthResponse(ConfidenceResponse):
    status: Literal["ok"]
    mode: Literal["mock", "real"]


class ClassifyRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = Field(min_length=1, max_length=10000)

    @field_validator("title", "description")
    @classmethod
    def java_field_limit(cls, value, info):
        limit = 255 if info.field_name == "title" else 10000
        if java_length(value) > limit:
            raise ValueError(f"{info.field_name} must be at most {limit} characters")
        return value

    @model_validator(mode="after")
    def fits_embedding(self):
        if java_length(self.title) + 1 + java_length(self.description) > 10000:
            raise ValueError("title and description together must be at most 10000 characters")
        return self


class ClassifyResponse(ConfidenceResponse):
    category: Category
    urgency: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class EmbedRequest(BaseModel):
    text: str = Field(min_length=1, max_length=10000)

    @field_validator("text")
    @classmethod
    def java_field_limit(cls, value):
        if java_length(value) > 10000:
            raise ValueError("text must be at most 10000 characters")
        return value


class EmbedResponse(ConfidenceResponse):
    embedding: list[float]
    model: str
    dimensions: int = Field(gt=0)


class TranscribeRequest(BaseModel):
    audio_base64: str = Field(min_length=1)
    mime_type: str = Field(min_length=1)
    language: str = Field(min_length=2, max_length=20)


class TranscribeResponse(ConfidenceResponse):
    text: str
    language: str


class ProposalChallenge(ClassifyRequest):
    category: Category


class ProposalUniversity(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    expertise: list[str] = Field(min_length=1)

    @field_validator("name")
    @classmethod
    def java_field_limit(cls, value):
        if java_length(value) > 255:
            raise ValueError("name must be at most 255 characters")
        return value


class DraftProposalRequest(BaseModel):
    challenge: ProposalChallenge
    university: ProposalUniversity


class DraftProposalResponse(ConfidenceResponse):
    proposal: str


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail
    confidence: Literal[0.0] = 0.0
