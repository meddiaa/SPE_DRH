"""Synthetic PDF inspection. Input via stdin; output only counts and booleans."""
import io
import json
import re
import sys
import unicodedata
from pypdf import PdfReader


def normalized(value):
    value = "".join(ch for ch in unicodedata.normalize("NFKC", value)
                    if unicodedata.category(ch) != "Cf").replace("ـ", "")
    return " ".join(value.split())


def contains_phrase(text, value):
    # Keep word boundaries: collapsing all spaces mistakes a name suffix for
    # the prefix of the next unrelated Arabic label (for example ابتداء).
    return any(re.search(r"(?<!\w)" + re.escape(candidate).replace(r"\ ", r"\s+") + r"(?!\w)", text)
               for candidate in [normalized(value), normalized(value)[::-1]])


def inspect_pdf(config):
    with open(config["path"], "rb") as stream:
        reader = PdfReader(io.BytesIO(stream.read()), strict=True)
    text = normalized("\n".join(page.extract_text() or "" for page in reader.pages))
    # Arabic extraction can return logical or visual order depending on the font.
    checks = [bool(contains_phrase(text, value)) for value in config["expected"]]
    unexpected = any(contains_phrase(text, value) for value in config.get("forbidden", []))
    return {"pages": len(reader.pages), "identityFieldsFound": checks,
            "otherEmployeeIdentityFound": unexpected, "hasText": bool(text)}


if __name__ == "__main__":
    try:
        # Node writes UTF-8; Windows Python otherwise decodes a pipe using cp1252.
        config = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        print(json.dumps(inspect_pdf(config)))
    except Exception:
        print(json.dumps({"inspectionFailed": True}))
        sys.exit(1)
