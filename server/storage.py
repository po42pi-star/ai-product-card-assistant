from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import JSON, Column, event
from sqlmodel import Field, Session, SQLModel, create_engine, select

from .schemas import Card, Notice, Source


def new_id() -> str:
    return uuid4().hex


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Product(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    demo: bool = False
    source: dict = Field(sa_column=Column(JSON, nullable=False))
    card: dict = Field(sa_column=Column(JSON, nullable=False))
    notice: dict = Field(sa_column=Column(JSON, nullable=False))
    stale: list = Field(sa_column=Column(JSON, nullable=False))
    photo_id: str | None = None
    revision: int = 0
    created_at: str = Field(default_factory=now, index=True)


class Version(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    product_id: str = Field(foreign_key="product.id", index=True)
    kind: str
    card: dict = Field(sa_column=Column(JSON, nullable=False))
    notice: dict = Field(sa_column=Column(JSON, nullable=False))
    stale: list = Field(sa_column=Column(JSON, nullable=False))
    source_revision: int
    context_hash: str
    pending: bool = False
    metadata_json: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: str = Field(default_factory=now, index=True)


class Message(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    product_id: str = Field(foreign_key="product.id", index=True)
    role: str
    text: str
    usage: dict | None = Field(default=None, sa_column=Column(JSON))
    metadata_json: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: str = Field(default_factory=now, index=True)


class Photo(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    product_id: str = Field(foreign_key="product.id", index=True)
    original: str
    prepared: str
    report: dict | None = Field(default=None, sa_column=Column(JSON))
    metadata_json: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))


def storage_engine(path: Path):
    path.mkdir(parents=True, exist_ok=True)
    engine = create_engine(f"sqlite:///{path / 'studio.sqlite3'}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def initialize(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")

    return engine


@contextmanager
def write(engine):
    with Session(engine) as session:
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        yield session
        session.commit()


def new_product(source: Source | None = None, demo=False) -> Product:
    source = source or Source()
    return Product(name=source.name, source=source.model_dump(), card=Card().model_dump(),
                   notice=Notice().model_dump(), stale=[], demo=demo)


def populated_fields(card: dict) -> list[str]:
    return [field for field, value in card.items() if value]


def recent_messages(session: Session, product_id: str, limit: int):
    result = session.exec(select(Message).where(Message.product_id == product_id)
                          .order_by(Message.created_at.desc()).limit(limit))
    return list(reversed(result.all()))
