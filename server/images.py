from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_FILE = 10 * 1024 * 1024
MAX_PIXELS = 36_000_000
FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}


@dataclass
class PreparedImage:
    extension: str
    model_bytes: bytes


def prepare(raw: bytes) -> PreparedImage:
    if not raw or len(raw) > MAX_FILE:
        raise ValueError("Размер фото должен быть от 1 байта до 10 МБ.")
    try:
        with Image.open(BytesIO(raw)) as verifier:
            extension = FORMATS.get(verifier.format or "")
            if not extension:
                raise ValueError("Поддерживаются только JPEG, PNG и WebP.")
            if verifier.width * verifier.height > MAX_PIXELS:
                raise ValueError("Изображение слишком большое. Уменьшите его до 36 мегапикселей.")
            verifier.verify()
        with Image.open(BytesIO(raw)) as original:
            image = ImageOps.exif_transpose(original)
            image.thumbnail((1440, 1440), Image.Resampling.LANCZOS)
            if "A" in image.getbands() or "transparency" in image.info:
                visible = Image.new("RGB", image.size, "#ffffff")
                rgba = image.convert("RGBA")
                visible.paste(rgba, mask=rgba.getchannel("A"))
                image = visible
            target = BytesIO()
            image.convert("RGB").save(target, "JPEG", quality=86, optimize=True)
        return PreparedImage(extension, target.getvalue())
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError):
        raise ValueError("Не удалось прочитать изображение. Выберите другой файл.") from None
