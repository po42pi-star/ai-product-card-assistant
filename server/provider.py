import base64
import os
import secrets
from dataclasses import dataclass, replace
from pathlib import Path
from threading import Lock
from typing import Literal

from dotenv import dotenv_values
from fastapi import HTTPException, Request, Response
from openai import APIConnectionError, APIStatusError, OpenAI
from pydantic import ValidationError

from .schemas import ConnectionUpdate, ModelReply

BASE_URL = "https://api.proxyapi.ru/v1"
MODELS = ("openai/gpt-6-luna", "openai/gpt-6-sol")
COOKIE = "product_studio_session"
MODE_COOKIE = "product_studio_mode"
Mode = Literal["server", "own"]


@dataclass(frozen=True)
class Connection:
    mode: Mode
    model: str
    key: str = ""


class Connections:
    def __init__(self, path: Path):
        values = dotenv_values(path)
        self.server_key = os.getenv("OPENAI_API_KEY", values.get("OPENAI_API_KEY") or "").strip()
        configured = os.getenv("OPENAI_CHAT_MODEL", values.get("OPENAI_CHAT_MODEL") or "")
        self.model = configured if configured in MODELS else MODELS[0]
        self.sessions: dict[str, Connection] = {}
        self.lock = Lock()

    def session_id(self, request: Request, response: Response) -> str:
        identifier = request.cookies.get(COOKIE, "")
        with self.lock:
            if identifier not in self.sessions:
                identifier = secrets.token_urlsafe(24)
                mode: Mode = "own" if request.cookies.get(MODE_COOKIE) == "own" else "server"
                self.sessions[identifier] = Connection(mode, self.model)
                response.set_cookie(COOKIE, identifier, httponly=True, samesite="strict", path="/api")
        return identifier

    def current(self, identifier: str) -> Connection:
        with self.lock:
            return self.sessions[identifier]

    def public(self, identifier: str) -> dict:
        state = self.current(identifier)
        return {
            "mode": state.mode, "model": state.model, "available": MODELS,
            "ready": bool(state.key if state.mode == "own" else self.server_key),
            "server_available": bool(self.server_key),
        }

    def update(self, identifier: str, payload: ConnectionUpdate):
        if payload.model not in MODELS:
            raise HTTPException(422, "Выберите модель из списка.")
        if payload.key and (not payload.key.isascii() or any(char.isspace() for char in payload.key)):
            raise HTTPException(422, "Ключ должен состоять из непрерывных символов ASCII.")
        with self.lock:
            stored_key = self.sessions[identifier].key
            key = (payload.key or stored_key) if payload.mode == "own" else ""
            self.sessions[identifier] = Connection(payload.mode, payload.model, key)

    def disconnect(self, identifier: str):
        with self.lock:
            self.sessions[identifier] = replace(self.sessions[identifier], mode="own", key="")

    def active(self, identifier: str) -> Connection:
        current = self.current(identifier)
        result = replace(current, key=self.server_key) if current.mode == "server" else current
        if not result.key:
            raise HTTPException(409, "Активный ключ отсутствует. Откройте настройки ProxyAPI.")
        return result


class ProviderError(Exception):
    pass


def strict_schema(value):
    if isinstance(value, list):
        return [strict_schema(item) for item in value]
    if not isinstance(value, dict):
        return value
    result = {}
    for key, item in value.items():
        if key in {"properties", "$defs"}:
            result[key] = {name: strict_schema(schema) for name, schema in item.items()}
        elif key not in {"title", "maxLength", "minLength", "maxItems"}:
            result[key] = strict_schema(item)
    return result


def usage_of(response) -> dict | None:
    usage = response.usage
    if not usage:
        return None
    details = usage.completion_tokens_details
    return {
        "input_tokens": usage.prompt_tokens,
        "output_tokens": usage.completion_tokens,
        "total_tokens": usage.total_tokens,
        "reasoning_tokens": details.reasoning_tokens if details else None,
    }


def request_completion(connection: Connection, messages, *, structured: bool, output_limit: int):
    options = {}
    if structured:
        options["response_format"] = {"type": "json_schema", "json_schema": {
            "name": "product_card_reply",
            "strict": True,
            "schema": strict_schema(ModelReply.model_json_schema()),
        }}
    try:
        with OpenAI(api_key=connection.key, base_url=BASE_URL, timeout=100, max_retries=0) as client:
            return client.chat.completions.create(
                model=connection.model, messages=messages, reasoning_effort="medium",
                max_completion_tokens=output_limit, **options,
            )
    except APIStatusError as failure:
        messages_by_status = {
            400: "ProxyAPI отклонил параметры. Проверьте поддержку формата, фото и уровня усилий у выбранной модели.",
            401: "ProxyAPI не принял ключ. Проверьте его в настройках.",
            402: "ProxyAPI сообщает о недостаточном балансе или лимите ключа.",
            403: "Ключу недоступна модель или операция.",
            404: "Выбранная модель или способ запроса недоступны.",
            429: "ProxyAPI ограничил частоту или квоту запросов. Повторите вручную позже.",
        }
        raise ProviderError(messages_by_status.get(failure.status_code, "ProxyAPI временно не отвечает.")) from None
    except APIConnectionError:
        raise ProviderError("Не удалось связаться с ProxyAPI. Проверьте интернет и повторите вручную.") from None


def generate(connection: Connection, instructions: str, text: str, photo_bytes: bytes | None):
    content = [{"type": "text", "text": text}]
    if photo_bytes:
        encoded = base64.b64encode(photo_bytes).decode("ascii")
        content.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{encoded}"}})
    result = request_completion(connection, [
        {"role": "system", "content": instructions},
        {"role": "user", "content": content},
    ], structured=True, output_limit=3200)
    choice = result.choices[0] if result.choices else None
    if not choice or choice.finish_reason != "stop" or not choice.message.content or choice.message.refusal:
        raise ProviderError("Модель вернула незавершённый ответ. Карточка сохранена.")
    try:
        return ModelReply.model_validate_json(choice.message.content), usage_of(result)
    except ValidationError:
        raise ProviderError("Ответ модели не прошёл проверку формата. Карточка сохранена.") from None


def test_connection(connection: Connection):
    result = request_completion(connection, [{"role": "user", "content": "Ответь одним словом: OK."}],
                                structured=False, output_limit=128)
    if not result.choices:
        raise ProviderError("ProxyAPI принял запрос, но модель не вернула ответ.")
    return {"message": "ProxyAPI принял запрос, модель ответила.", "usage": usage_of(result)}
