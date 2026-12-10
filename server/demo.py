from pathlib import Path
from shutil import copyfile

from sqlmodel import select

from .prompts import context_hash
from .schemas import Card, Fact, Notice, Source
from .storage import Message, Photo, Product, Version, new_product, write

ROOT = Path(__file__).resolve().parents[1]


def seed_demo(engine, path: Path):
    with write(engine) as session:
        if session.exec(select(Product.id).limit(1)).first():
            return

        facts = [
            Fact(label="Цвет", value="Лавандовый"),
            Fact(label="Материал корпуса", value="Металл"),
            Fact(label="Артикул", value="FL-01"),
        ]
        source = Source(
            name="Настольная лампа Forma",
            notes="Настольная лампа Forma для рабочего стола и чтения. Металлический корпус, матовая лавандовая поверхность. Направленный свет, круглое основание.",
            category="lighting",
            facts=facts,
        )
        card = Card(
            title=source.name,
            short="Лаконичная лампа для работы и чтения. Матовый лавандовый корпус и направленный свет для рабочего стола или тумбы.",
            full="Forma освещает место, где вы читаете или работаете. Матовый металлический корпус и круглое основание дополняют простой силуэт лампы.",
            benefits=["Направленный свет для чтения и работы за столом.", "Круглое основание удобно разместить на столе или тумбе."],
            specs=facts,
        )
        notice = Notice(questions=["Уточните тип источника света, если его нужно указать в карточке."])
        product = new_product(source, demo=True)
        product.card = card.model_dump()
        product.notice = notice.model_dump()
        photo = Photo(product_id=product.id, original="demo/forma-lamp.jpg", prepared="demo/forma-lamp.jpg")
        directory = path / "demo"
        directory.mkdir(exist_ok=True)
        copyfile(ROOT / "frontend/public/forma-lamp.jpg", directory / "forma-lamp.jpg")
        product.photo_id = photo.id
        session.add(product)
        session.flush()
        session.add(photo)
        session.add(Version(product_id=product.id, kind="Демопример", card=product.card, notice=product.notice,
                            stale=[], source_revision=0, context_hash=context_hash(product.source, photo.id)))
        session.add(Message(product_id=product.id, role="assistant",
                            text="Здравствуйте! Помогу создать карточку, улучшить описание или разобрать фотографию."))
        session.add(Message(product_id=product.id, role="user", text="Собери карточку для настольной лампы Forma."))
        session.add(Message(product_id=product.id, role="assistant",
                            text="Карточка готова. В описании использованы сведения о корпусе, цвете и направленном свете. Тип источника света стоит уточнить."))
