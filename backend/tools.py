from datetime import datetime, timezone
import json
from pathlib import Path
import httpx

BASE_DIR = Path(__file__).resolve().parent
MEMORY_FILE = BASE_DIR / "memory.json"


def check_website(url: str) -> dict:
    """Checks a website's HTTP status, response time in ms, HTML title, and server header.

    Args:
        url: The website URL to check (with or without https://).
    """
    cleaned_url = url.strip()
    if not cleaned_url:
        return {"error": "No URL was provided."}

    if not cleaned_url.startswith(("http://", "https://")):
        cleaned_url = f"https://{cleaned_url}"

    start = datetime.now(timezone.utc)
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            response = client.get(
                cleaned_url,
                headers={"User-Agent": "VEX-Agent/1.0 (+https://localhost)"},
            )
        elapsed_ms = round(
            (datetime.now(timezone.utc) - start).total_seconds() * 1000, 1
        )

        html = response.text or ""
        title = "No <title> tag found"
        lower_html = html.lower()
        start_idx = lower_html.find("<title>")
        end_idx = lower_html.find("</title>", start_idx + 7) if start_idx != -1 else -1
        if start_idx != -1 and end_idx != -1:
            extracted = html[start_idx + 7 : end_idx].strip()
            title = extracted if extracted else "Empty <title> tag"

        return {
            "requested_url": cleaned_url,
            "final_url": str(response.url),
            "status_code": response.status_code,
            "response_time_ms": elapsed_ms,
            "title": title,
            "server": response.headers.get("server", "unknown"),
            "content_type": response.headers.get("content-type", "unknown"),
        }
    except httpx.TimeoutException:
        return {"url": cleaned_url, "error": "Request timed out after 8 seconds."}
    except httpx.RequestError as exc:
        return {"url": cleaned_url, "error": f"Network error: {exc}"}
    except Exception as exc:
        return {"url": cleaned_url, "error": f"Unexpected error: {exc}"}


def load_vibe_notes() -> list[str]:
    """Loads saved notes from memory.json safely."""
    if not MEMORY_FILE.exists():
        return []
    try:
        raw = MEMORY_FILE.read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(item) for item in data if str(item).strip()]
        return []
    except Exception:
        return []


def save_vibe_note(note: str) -> dict:
    """Saves a note, preference, project detail, or inside joke to memory.json.

    Args:
        note: A clear, concise note to remember for future messages.
    """
    cleaned_note = note.strip()
    if not cleaned_note:
        return {"saved": False, "error": "Note cannot be empty."}

    notes = load_vibe_notes()
    notes.append(cleaned_note)
    MEMORY_FILE.write_text(
        json.dumps(notes, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return {
        "saved": True,
        "total_notes": len(notes),
        "note": cleaned_note,
    }


def analyze_snippet_stats(code_or_text: str) -> dict:
    """Counts lines, non-empty lines, characters, and words in a code or text snippet.

    Args:
        code_or_text: The code or text block to measure.
    """
    lines = code_or_text.splitlines()
    non_empty_lines = [line for line in lines if line.strip()]
    words = code_or_text.split()
    return {
        "total_lines": len(lines),
        "non_empty_lines": len(non_empty_lines),
        "word_count": len(words),
        "character_count": len(code_or_text),
    }


def get_current_utc_time() -> dict:
    """Returns the current date and time in UTC."""
    now = datetime.now(timezone.utc)
    return {
        "utc_iso": now.isoformat(),
        "date": now.strftime("%Y-%m-%d"),
        "time_utc": now.strftime("%H:%M:%S"),
    }


ALL_TOOLS = [
    check_website,
    save_vibe_note,
    analyze_snippet_stats,
    get_current_utc_time,
]