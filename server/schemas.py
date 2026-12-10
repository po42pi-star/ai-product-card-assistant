from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


Line = Annotated[str, Field(min_length=1, max_length=500)]
Scenario = Literal["create", "improve", "photo"]


class Fact(Strict):
    label: Annotated[str, Field(min_length=1, max_length=100)]
    value: Annotated[str, Field(min_length=1, max_length=300)]


class Source(Strict):
    name: str = Field(default="Новый товар", max_length=140)
    notes: str = Field(default="", max_length=6000)
    original: str = Field(default="", max_length=8000)
    category: str = Field(default="", max_length=80)
    platform: str = Field(default="", max_length=120)
    audience: str = Field(default="", max_length=300)
    style: str = Field(default="", max_length=300)
    facts: list[Fact] = Field(default_factory=list, max_length=35)

    @model_validator(mode="after")
    def normalize_name(self):
        self.name = self.name or "Новый товар"
        return self


class Card(Strict):
    title: str = Field(default="", max_length=300)
    short: str = Field(default="", max_length=2000)
    full: str = Field(default="", max_length=6000)
    benefits: list[Line] = Field(default_factory=list, max_length=15)
    specs: list[Fact] = Field(default_factory=list, max_length=35)


class Notice(Strict):
    questions: list[Line] = Field(default_factory=list, max_length=12)
    remarks: list[Line] = Field(default_factory=list, max_length=12)


class PhotoReport(Strict):
    observations: list[Line] = Field(max_length=10)
    assumptions: list[Line] = Field(max_length=10)
    quality: list[Line] = Field(max_length=10)
    shots: list[Line] = Field(max_length=10)
    brief: str = Field(max_length=2500)
    image_prompt: str = Field(max_length=2500)


class SourcedFact(Fact):
    evidence: Line


class SourcedBenefit(Strict):
    text: Line
    evidence: Line


class GeneratedCard(Strict):
    title: str = Field(max_length=300)
    short: str = Field(max_length=2000)
    full: str = Field(max_length=6000)
    benefits: list[SourcedBenefit] = Field(max_length=15)
    specs: list[SourcedFact] = Field(max_length=35)


class ModelReply(Strict):
    message: Annotated[str, Field(min_length=1, max_length=2500)]
    questions: list[Line] = Field(max_length=12)
    remarks: list[Line] = Field(max_length=12)
    card: GeneratedCard | None
    photo: PhotoReport | None


class Revision(Strict):
    revision: int = Field(ge=0)


class SourceUpdate(Revision):
    source: Source


class CardUpdate(Revision):
    card: Card


class AssistantRequest(Strict):
    scenario: Scenario
    text: str = Field(default="", max_length=4000)


class ConnectionUpdate(Strict):
    mode: Literal["server", "own"]
    model: str = Field(max_length=100)
    key: str = Field(default="", max_length=1024, exclude=True)
