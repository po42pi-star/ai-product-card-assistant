import hashlib
import json
from pathlib import Path

from .schemas import Card, GeneratedCard, Source

ROOT = Path(__file__).resolve().parents[1]
KNOWLEDGE = ROOT / "knowledge"
CATEGORY_FILES = {
    "lighting": "lighting.md",
    "home": "home.md",
    "apparel": "apparel.md",
}
HISTORY_LIMIT = 6_000


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def context_hash(source: dict, photo_id: str | None) -> str:
    return digest(json.dumps([source, photo_id], ensure_ascii=False, sort_keys=True))


def rules(category: str) -> tuple[str, dict]:
    selected = ["general.md"]
    if category in CATEGORY_FILES:
        selected.append(CATEGORY_FILES[category])
    system = (KNOWLEDGE / "system.md").read_text(encoding="utf-8")
    materials = {name: (KNOWLEDGE / name).read_text(encoding="utf-8") for name in selected}
    info = {"prompt": digest(system), "materials": {name: digest(body) for name, body in materials.items()}}
    return "\n\n".join([system, "## Материалы для текущего запроса", *materials.values()]), info


def build_input(source: Source, card: Card, messages: list[dict], scenario: str, user_text: str,
                report: dict | None) -> str:
    history = []
    remaining = HISTORY_LIMIT
    for message in reversed(messages):
        size = len(message["text"])
        if size > remaining:
            break
        history.insert(0, message)
        remaining -= size
    return json.dumps({
        "scenario": scenario,
        "request": user_text,
        "working_name": "" if source.name == "Новый товар" else source.name,
        "known_notes": source.notes,
        "confirmed_specs": [f"{fact.label}: {fact.value}" for fact in source.facts],
        "unverified_original_text": source.original,
        "platform_hint": source.platform,
        "audience_hint": source.audience,
        "style_hint": source.style,
        "active_card": card.model_dump(),
        "visual_observations_unconfirmed": None if scenario == "photo" else report,
        "recent_dialogue": history,
    }, ensure_ascii=False)


def normalize(value: str) -> str:
    return " ".join(value.casefold().replace("ё", "е").split())


def grounded_card(generated: GeneratedCard, source: Source) -> tuple[Card, bool]:
    trusted = [
        source.name if source.name != "Новый товар" else "",
        source.notes,
        *(f"{fact.label}: {fact.value}" for fact in source.facts),
    ]
    documents = [normalize(value) for value in trusted]
    specs = []
    benefits = []

    for fact in generated.specs:
        quote = normalize(fact.evidence)
        if normalize(fact.value) in quote and any(quote in text for text in documents):
            specs.append({"label": fact.label, "value": fact.value})

    for benefit in generated.benefits:
        if any(normalize(benefit.evidence) in text for text in documents):
            benefits.append(benefit.text)

    card = Card(title=generated.title, short=generated.short, full=generated.full, specs=specs, benefits=benefits)
    filtered = len(specs) != len(generated.specs) or len(benefits) != len(generated.benefits)
    return card, filtered
