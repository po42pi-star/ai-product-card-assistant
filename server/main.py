import os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlmodel import SQLModel, Session, select
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import provider
from .demo import seed_demo
from .images import MAX_FILE, prepare
from .prompts import build_input, context_hash, grounded_card, rules
from .schemas import AssistantRequest, Card, CardUpdate, ConnectionUpdate, Notice, Revision, Source, SourceUpdate
from .storage import Message, Photo, Product, Version, new_id, new_product, populated_fields, recent_messages, storage_engine, write

ROOT = Path(__file__).resolve().parents[1]


def get_product(session: Session, product_id: str) -> Product:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(404, "Товар не найден.")
    return product


def check_revision(product: Product, expected: int):
    if product.revision != expected:
        raise HTTPException(409, "Карточка или исходные данные изменились. Откройте свежую версию перед сохранением.")


def summary(product: Product) -> dict:
    name = product.name
    if name == "Новый товар":
        name = product.card.get("title") or name
    return {"id": product.id, "name": name, "demo": product.demo}


def display(session: Session, product: Product) -> dict:
    photos = session.exec(select(Photo).where(Photo.product_id == product.id)).all() if product.photo_id else []
    current = next((photo for photo in photos if photo.id == product.photo_id), None)
    all_versions = session.exec(select(Version).where(Version.product_id == product.id)
                                .order_by(Version.created_at.desc())).all()
    return {
        **summary(product),
        "source": product.source,
        "card": product.card,
        "notice": product.notice,
        "stale": product.stale,
        "revision": product.revision,
        "photo": {
            "id": current.id, "url": f"/api/products/{product.id}/photo/{current.id}",
            "report": current.report,
            "previous_report": any(photo.report for photo in photos if photo.id != current.id),
        } if current else None,
        "messages": [
            {"id": message.id, "role": message.role, "text": message.text, "usage": message.usage}
            for message in recent_messages(session, product.id, 100)
        ],
        "versions": [
            {"id": version.id, "kind": version.kind, "created_at": version.created_at,
             "card": version.card, "notice": version.notice, "stale": version.stale,
             "pending": version.pending}
            for version in all_versions
        ],
    }


def snapshot(product: Product, kind: str) -> Version:
    return Version(product_id=product.id, kind=kind, card=product.card, notice=product.notice,
                   stale=product.stale, source_revision=product.revision,
                   context_hash=context_hash(product.source, product.photo_id))


def create_app(data_dir: Path | None = None, env_path: Path | None = None) -> FastAPI:
    path = data_dir or Path(os.getenv("PRODUCT_STUDIO_DATA_DIR", str(ROOT / "studio_data")))
    engine = storage_engine(path)
    connections = provider.Connections(env_path or ROOT / ".env")

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        SQLModel.metadata.create_all(engine)
        seed_demo(engine, path)
        yield
        engine.dispose()

    app = FastAPI(title="Студия товара", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @app.middleware("http")
    async def protect_local_writes(request: Request, call_next):
        origin = request.headers.get("origin")
        if request.method not in {"GET", "HEAD", "OPTIONS"} and origin:
            parsed = urlparse(origin)
            if parsed.scheme != "http" or parsed.netloc != request.headers.get("host"):
                return JSONResponse({"detail": "Запрос отклонён. Откройте локальное приложение напрямую."}, 403)
        if request.url.path.startswith("/api/"):
            size = request.headers.get("content-length", "")
            if size.isdigit() and int(size) > MAX_FILE + 64 * 1024:
                return JSONResponse({"detail": "Размер фото не должен превышать 10 МБ."}, 413)
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(_: Request, __: RequestValidationError):
        return JSONResponse({"detail": "Проверьте формат и длину введённых данных."}, 422)

    @app.exception_handler(provider.ProviderError)
    async def provider_error(_: Request, exc: provider.ProviderError):
        return JSONResponse({"detail": str(exc)}, 502)

    def browser_session(request: Request, response: Response):
        return connections.session_id(request, response)

    @app.get("/api/connection")
    def get_connection(identifier: str = Depends(browser_session)):
        return connections.public(identifier)

    @app.put("/api/connection")
    def set_connection(payload: ConnectionUpdate, response: Response, identifier: str = Depends(browser_session)):
        connections.update(identifier, payload)
        response.set_cookie(provider.MODE_COOKIE, payload.mode, httponly=True, samesite="strict", path="/api")
        return connections.public(identifier)

    @app.delete("/api/connection/key")
    def disconnect(response: Response, identifier: str = Depends(browser_session)):
        connections.disconnect(identifier)
        response.set_cookie(provider.MODE_COOKIE, "own", httponly=True, samesite="strict", path="/api")
        return connections.public(identifier)

    @app.post("/api/connection/test")
    def probe(identifier: str = Depends(browser_session)):
        return provider.test_connection(connections.active(identifier))

    @app.get("/api/products")
    def products():
        with Session(engine) as session:
            return [summary(product) for product in session.exec(select(Product).order_by(Product.created_at.desc()))]

    @app.post("/api/products", status_code=201)
    def create_product(source: Source | None = None):
        with write(engine) as session:
            product = new_product(source)
            session.add(product)
            session.flush()
            return display(session, product)

    @app.get("/api/products/{product_id}")
    def detail(product_id: str):
        with Session(engine) as session:
            return display(session, get_product(session, product_id))

    @app.put("/api/products/{product_id}/source")
    def save_source(product_id: str, payload: SourceUpdate):
        with write(engine) as session:
            product = get_product(session, product_id)
            check_revision(product, payload.revision)
            updated = payload.source.model_dump()
            if updated != product.source:
                changed = {key for key, value in updated.items() if value != product.source.get(key)}
                affected = list(Card.model_fields)
                if changed <= {"platform", "audience", "style"}:
                    affected = ["title", "short", "full", "benefits"]
                product.stale = list(dict.fromkeys([*product.stale, *[field for field in affected if product.card.get(field)]]))
                product.name = payload.source.name
                product.source = updated
                product.revision += 1
                session.add(product)
            return display(session, product)

    @app.put("/api/products/{product_id}/card")
    def save_card(product_id: str, payload: CardUpdate):
        with write(engine) as session:
            product = get_product(session, product_id)
            check_revision(product, payload.revision)
            updated = payload.card.model_dump()
            product.stale = [field for field in product.stale if product.card[field] == updated[field]]
            product.card = updated
            product.revision += 1
            session.add(product)
            session.add(snapshot(product, "Ручная правка"))
            return display(session, product)

    @app.post("/api/products/{product_id}/versions/{version_id}/apply")
    def apply_version(product_id: str, version_id: str, payload: Revision):
        with write(engine) as session:
            product = get_product(session, product_id)
            check_revision(product, payload.revision)
            version = session.get(Version, version_id)
            if not version or version.product_id != product_id:
                raise HTTPException(404, "Версия не найдена.")
            product.card = version.card
            product.notice = version.notice
            product.stale = (version.stale if version.context_hash == context_hash(product.source, product.photo_id)
                             else populated_fields(version.card))
            product.revision += 1
            if version.pending:
                version.pending = False
                version.kind = "Версия ассистента"
                session.add(version)
            else:
                session.add(snapshot(product, "Восстановление"))
            session.add(product)
            return display(session, product)

    @app.post("/api/products/{product_id}/photo")
    def upload(product_id: str, image: UploadFile = File()):
        raw = image.file.read(MAX_FILE + 1)
        try:
            prepared = prepare(raw)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        with write(engine) as session:
            product = get_product(session, product_id)
            identifier = new_id()
            photo_dir = path / product.id
            photo_dir.mkdir(exist_ok=True)
            original = photo_dir / f"{identifier}.{prepared.extension}"
            copy = photo_dir / f"{identifier}-model.jpg"
            original.write_bytes(raw)
            copy.write_bytes(prepared.model_bytes)
            photo = Photo(id=identifier, product_id=product.id, original=str(original.relative_to(path)),
                          prepared=str(copy.relative_to(path)))
            product.photo_id = photo.id
            product.revision += 1
            session.add(photo)
            session.add(product)
            return display(session, product)

    @app.get("/api/products/{product_id}/photo/{photo_id}")
    def get_photo(product_id: str, photo_id: str):
        with Session(engine) as session:
            photo = session.get(Photo, photo_id)
            if not photo or photo.product_id != product_id or not (path / photo.original).is_file():
                raise HTTPException(404, "Фото не найдено.")
            return FileResponse(path / photo.original, headers={"X-Content-Type-Options": "nosniff"})

    @app.post("/api/products/{product_id}/assistant")
    def assistant(product_id: str, payload: AssistantRequest, identifier: str = Depends(browser_session)):
        with Session(engine) as session:
            product = get_product(session, product_id)
            source = Source.model_validate(product.source)
            card = Card.model_validate(product.card)
            photo = session.get(Photo, product.photo_id) if product.photo_id else None
            initial_revision = product.revision
            initial_hash = context_hash(product.source, product.photo_id)
            history = [{"role": message.role, "text": message.text}
                       for message in recent_messages(session, product_id, 8)]
        if payload.scenario == "improve" and not payload.text:
            raise HTTPException(422, "Опишите, что нужно изменить в готовом тексте.")
        if payload.scenario == "photo" and not photo:
            raise HTTPException(422, "Сначала загрузите фотографию товара.")

        connection = connections.active(identifier)
        instructions, metadata = rules(source.category)
        report = photo.report if photo else None
        data = build_input(source, card, history, payload.scenario, payload.text, report)
        try:
            photo_bytes = (path / photo.prepared).read_bytes() if photo and payload.scenario == "photo" else None
        except OSError:
            raise HTTPException(409, "Подготовленное фото недоступно. Загрузите его ещё раз.") from None
        reply, usage = provider.generate(connection, instructions, data, photo_bytes)
        metadata["model"] = connection.model
        metadata["scenario"] = payload.scenario

        if payload.scenario == "photo" and (reply.photo is None or reply.card is not None):
            raise provider.ProviderError("Ответ не содержит корректного анализа фото. Сохранённые данные не изменились.")
        if payload.scenario != "photo" and reply.photo is not None:
            raise provider.ProviderError("Ответ не соответствует текстовому сценарию. Карточка сохранена.")

        proposed_card = None
        remarks = list(reply.remarks)
        if reply.card:
            proposed_card, filtered = grounded_card(reply.card, source)
            if filtered:
                note = "Часть свойств или преимуществ пропущена: источник не подтвердил их."
                remarks = [*remarks[:11], note]
            if not populated_fields(proposed_card.model_dump()):
                proposed_card = None

        with write(engine) as session:
            product = get_product(session, product_id)
            notice = Notice(questions=reply.questions, remarks=remarks)
            request_text = payload.text or {"create": "Создай карточку товара.", "photo": "Проанализируй фото товара."}[payload.scenario]
            message = reply.message
            proposal = None
            if reply.photo:
                stored = session.get(Photo, photo.id)
                stored.report = reply.photo.model_dump()
                stored.metadata_json = metadata
                session.add(stored)
                if product.photo_id != stored.id:
                    message = "Ответ относится к предыдущей фотографии. " + message
            elif proposed_card:
                proposal = Version(product_id=product.id, kind="Предложение ассистента",
                                   card=proposed_card.model_dump(), notice=notice.model_dump(),
                                   stale=[], source_revision=initial_revision, context_hash=initial_hash,
                                   metadata_json={**metadata, "usage": usage}, pending=True)
                session.add(proposal)
            elif product.revision == initial_revision:
                product.notice = notice.model_dump()
                session.add(product)

            session.add(Message(product_id=product.id, role="user", text=request_text))
            session.add(Message(product_id=product.id, role="assistant", text=message, usage=usage, metadata_json=metadata))
            return {"product": display(session, product), "proposal": proposal.id if proposal else None}

    dist = ROOT / "frontend/dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
    return app
