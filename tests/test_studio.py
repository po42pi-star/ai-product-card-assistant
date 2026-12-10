from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Event

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlmodel import Session, select

from server import provider
from server.main import create_app
from server.schemas import ModelReply
from server.storage import Message, storage_engine


@pytest.fixture
def studio(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "not-a-real-server-key")
    monkeypatch.delenv("OPENAI_CHAT_MODEL", raising=False)
    directory = tmp_path / "data"
    app = create_app(directory, tmp_path / ".env")
    with TestClient(app, base_url="http://127.0.0.1") as client:
        assert client.get("/api/connection").status_code == 200
        yield client, app, directory


def create(client):
    result = client.post("/api/products")
    assert result.status_code == 201
    return "/api/products/" + result.json()["id"], result.json()


def source(client, path, product, **updates):
    result = client.put(path + "/source", json={"revision": product["revision"], "source": {**product["source"], **updates}})
    assert result.status_code == 200
    return result.json()


def reply(*, card=None, photo=None, questions=None):
    return ModelReply(message="Готово", questions=questions or [], remarks=[], card=card, photo=photo)


def generate(client, path, scenario="create", text=""):
    return client.post(path + "/assistant", json={"scenario": scenario, "text": text})


def apply(client, path, result):
    return client.post(path + "/versions/" + result["proposal"] + "/apply", json={"revision": result["product"]["revision"]})


def photo_bytes(color="#9687bb"):
    data = BytesIO()
    Image.new("RGB", (1700, 900), color).save(data, "PNG")
    return data.getvalue()


def gallery(client, path, raw):
    return client.post(path + "/photo", files={"image": ("some-name.jpg", raw, "image/jpeg")})


def sample_card(title="Лампа"):
    return {
        "title": title, "short": "Фиолетовая лампа.", "full": "",
        "benefits": [{"text": "Яркость 1000 лм", "evidence": "яркость 1000 лм"}],
        "specs": [
            {"label": "Цвет", "value": "фиолетовый", "evidence": "Цвет: фиолетовый"},
            {"label": "Мощность", "value": "15 Вт", "evidence": "Цвет: фиолетовый"},
        ],
    }


def test_creation_uses_selected_knowledge_and_checks_provenance(studio, monkeypatch):
    client, _, directory = studio
    path, product = create(client)
    source(client, path, product, name="Лампа", notes="Цвет: фиолетовый", category="lighting")
    calls = []

    def stub(connection, instructions, data, image):
        calls.append((instructions, data, image))
        return reply(card=sample_card()), None

    monkeypatch.setattr(provider, "generate", stub)
    result = generate(client, path).json()
    assert result["product"]["card"]["title"] == ""
    product = apply(client, path, result).json()
    assert product["card"]["title"] == "Лампа"
    assert product["card"]["specs"] == [{"label": "Цвет", "value": "фиолетовый"}]
    assert product["card"]["benefits"] == []
    assert product["notice"]["remarks"]
    assert "# Универсальная карточка" in calls[0][0]
    assert "# Освещение" in calls[0][0]
    assert "# Дом и хранение" not in calls[0][0]
    assert calls[0][2] is None
    with Session(storage_engine(directory)) as session:
        product_id = product["id"]
        saved = session.exec(select(Message).where(Message.product_id == product_id, Message.role == "assistant")).one()
        assert "lighting.md" in saved.metadata_json["materials"]
        assert saved.metadata_json["prompt"]


def test_source_change_and_stale_version_are_visible(studio, monkeypatch):
    client, _, _ = studio
    path, product = create(client)
    product = source(client, path, product, name="Лампа", notes="Цвет: фиолетовый")
    monkeypatch.setattr(provider, "generate", lambda *_: (reply(card=sample_card()), None))
    product = apply(client, path, generate(client, path).json()).json()
    original = product["versions"][0]["id"]
    product = source(client, path, product, notes="Цвет: белый")
    assert {"title", "short", "specs"}.issubset(product["stale"])
    restored = client.post(path + f"/versions/{original}/apply", json={"revision": product["revision"]}).json()
    assert restored["card"]["specs"][0]["value"] == "фиолетовый"
    assert "specs" in restored["stale"]
    assert restored["source"]["notes"] == "Цвет: белый"


def test_delayed_response_does_not_replace_manual_edit(studio, monkeypatch):
    client, _, _ = studio
    path, product = create(client)
    other_path, _ = create(client)
    started, release = Event(), Event()

    def stub(*_):
        started.set()
        assert release.wait(5)
        return reply(card=sample_card("Автоматический ответ")), None

    monkeypatch.setattr(provider, "generate", stub)
    with ThreadPoolExecutor() as pool:
        future = pool.submit(generate, client, path)
        assert started.wait(5)
        saved = client.put(path + "/card", json={"revision": product["revision"], "card": {"title": "Ручной текст"}})
        release.set()
        assert saved.status_code == 200
        result = future.result().json()
    assert result["product"]["card"]["title"] == "Ручной текст"
    assert client.post(path + "/versions/" + result["proposal"] + "/apply", json={"revision": product["revision"]}).status_code == 409
    assert client.post(other_path + "/versions/" + result["proposal"] + "/apply", json={"revision": 0}).status_code == 404
    assert client.get(other_path).json()["messages"] == []
    assert apply(client, path, result).json()["card"]["title"] == "Автоматический ответ"
    assert len(client.get(path).json()["versions"]) == 2


def test_photo_upload_uses_actual_format_and_text_uses_saved_analysis(studio, monkeypatch):
    client, _, _ = studio
    path, product = create(client)
    source(client, path, product, name="Лампа")
    assert gallery(client, path, b"wrong").status_code == 422
    assert client.get(path).json()["source"]["name"] == "Лампа"
    product = gallery(client, path, photo_bytes()).json()
    assert product["photo"]["report"] is None
    calls = []

    def stub(connection, instructions, data, image):
        calls.append((data, image))
        if image:
            prepared = Image.open(BytesIO(image))
            assert prepared.format == "JPEG"
            assert max(prepared.size) == 1440
            return reply(photo={
                "observations": ["Виден плафон."], "assumptions": ["Материал неизвестен."],
                "quality": ["Мягкий свет."], "shots": ["Показать основание."], "brief": "Снять сбоку.",
                "image_prompt": "",
            }), None
        return reply(questions=["Уточните мощность."]), None

    monkeypatch.setattr(provider, "generate", stub)
    analyzed = generate(client, path, "photo", "Составь задание фотографу").json()["product"]
    assert analyzed["photo"]["report"]["brief"] == "Снять сбоку."
    assert analyzed["card"]["specs"] == []
    assert generate(client, path, "improve", "Сократи описание").status_code == 200
    assert calls[-1][1] is None and "Виден плафон" in calls[-1][0]
    replacement = gallery(client, path, photo_bytes("#aaccee")).json()
    assert replacement["photo"]["report"] is None
    assert replacement["photo"]["previous_report"]


def test_provider_failure_preserves_card_and_own_keys_do_not_fall_back(studio, monkeypatch):
    client, app, _ = studio
    path, product = create(client)
    client.put(path + "/card", json={"revision": product["revision"], "card": {"title": "Ручной текст"}})
    own = {"mode": "own", "model": provider.MODELS[0], "key": "not-a-real-own-key"}
    response = client.put("/api/connection", json=own)
    assert response.json()["mode"] == "own"
    assert own["key"] not in response.text

    called = []

    def stub(connection, *_):
        called.append(connection.key)
        raise provider.ProviderError("Ответ модели не прошёл проверку формата.")

    monkeypatch.setattr(provider, "generate", stub)
    assert generate(client, path).status_code == 502
    with TestClient(app, base_url="http://127.0.0.1") as second:
        assert second.get("/api/connection").json()["mode"] == "server"
        assert generate(second, path).status_code == 502
    assert called == ["not-a-real-own-key", "not-a-real-server-key"]
    client.delete("/api/connection/key")
    assert generate(client, path).status_code == 409
    assert len(called) == 2
    assert client.get(path).json()["card"]["title"] == "Ручной текст"
    assert client.get(path).json()["messages"] == []


def test_schema_keeps_title_property():
    schema = provider.strict_schema(ModelReply.model_json_schema())
    card = schema["$defs"]["GeneratedCard"]
    assert "title" in card["properties"]
    assert set(card["required"]) == set(card["properties"])


def test_dialog_questions_do_not_create_empty_version(studio, monkeypatch):
    client, _, _ = studio
    path, _ = create(client)
    monkeypatch.setattr(provider, "generate", lambda *_: (reply(questions=["Какой это товар?"]), None))
    result = generate(client, path, text="Мощность не знаю. Придумай.").json()
    assert result["proposal"] is None
    assert result["product"]["notice"]["questions"] == ["Какой это товар?"]
    assert len(result["product"]["messages"]) == 2
    assert result["product"]["versions"] == []
