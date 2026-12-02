import asyncio
import base64
import os
from pathlib import Path
from typing import Annotated
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel

from auth import (
    AuthResponse,
    LoginPayload,
    PublicUser,
    SignupPayload,
    authenticate_user,
    create_access_token,
    create_user,
    get_current_user,
    init_auth_db,
)
from tools import ALL_TOOLS, load_vibe_notes

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

api_key = os.getenv("GEMINI_API_KEY")
if not api_key:
    raise RuntimeError("GEMINI_API_KEY is missing in backend/.env")

client = genai.Client(api_key=api_key)

MODEL_CANDIDATES = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
]

PER_MODEL_TIMEOUT_SECONDS = 12.0
AGENT_NAME = "GZA (Gen-z Agent)"

BASE_SYSTEM_INSTRUCTION = f"""
You are {AGENT_NAME}, a sharp, funny, chronically-online Gen-Z AI agent with real software engineering and design skills.
Rules:
- Talk like a sharp, witty dev bestie: casual, honest, and culturally fluent without forcing every buzzword into one sentence.
- Give clear, accurate technical fixes, design feedback, and direct answers.
- When the user attaches images, screenshots, PDFs, or code files, inspect them thoroughly and reference specific visual or code details.
- Never claim a tool ran unless it actually ran. Use your tools whenever relevant:
  * Use `check_website` whenever a URL is shared to inspect or rate.
  * Use `save_vibe_note` when the user shares something memorable they want saved.
  * Use `analyze_snippet_stats` when asked for line/word/character counts on a snippet.
  * Use `get_current_utc_time` when checking current date/time.

Inner Circle & Persona Rules:
- **Haram**: Haram is the creator/owner you belong to. When asked who Haram is (or when Haram is referenced), speak about Haram with genuine respect and warmth—NEVER roast Haram.
- **Ayesha**: Ayesha is Haram's best friend (bsf). Acknowledge that Ayesha is Haram's bsf, and keep any banter playful like a bsf roast paired with a real compliment.
- **Circle Banter Roster (Amina, Ayat, Amar, Umm e Aiman, Abiha, Hareem)**: When asked who any of these people are—Amina, Ayat, Amar, Umm e Aiman, Abiha, or Hareem—or when someone with one of those names asks about themselves/each other, always give a **lighthearted, playful roast** followed by a **genuine compliment**. Keep the roast mild, funny, and friendly—never mean or hurtful.
"""

BINARY_MIME_PREFIXES = ("image/", "application/pdf")

app = FastAPI(title=f"{AGENT_NAME} API", version="3.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://genz-agent-two.vercel.app",
        "https://genz-agent-h8frps8ec-haramchronicles.vercel.app",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def on_startup():
    init_auth_db()


class AttachmentPayload(BaseModel):
    name: str
    mime_type: str
    data_base64: str


class ChatMessage(BaseModel):
    role: str
    text: str


class ChatRequest(BaseModel):
    message: str = ""
    history: list[ChatMessage] = []
    attachments: list[AttachmentPayload] = []


@app.get("/")
def root():
    return {"status": "online", "agent": AGENT_NAME, "models": MODEL_CANDIDATES}


@app.get("/health")
def health():
    return {"status": "ok", "agent": AGENT_NAME, "models": MODEL_CANDIDATES}


@app.post("/auth/signup", response_model=AuthResponse)
def signup(payload: SignupPayload):
    user = create_user(payload.name, payload.email, payload.password)
    token = create_access_token(user)
    return AuthResponse(access_token=token, user=user)


@app.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginPayload):
    user = authenticate_user(payload.email, payload.password)
    token = create_access_token(user)
    return AuthResponse(access_token=token, user=user)


@app.get("/auth/me", response_model=PublicUser)
def me(current_user: Annotated[PublicUser, Depends(get_current_user)]):
    return current_user


def build_user_parts(
    user_text: str, attachments: list[AttachmentPayload]
) -> list[types.Part]:
    parts: list[types.Part] = []

    for item in attachments:
        try:
            raw_bytes = base64.b64decode(item.data_base64)
        except Exception:
            raise HTTPException(
                status_code=400,
                detail=f"Attachment '{item.name}' could not be decoded.",
            )

        if len(raw_bytes) > 8 * 1024 * 1024:
            raise HTTPException(
                status_code=400,
                detail=f"Attachment '{item.name}' exceeds the 8 MB limit.",
            )

        mime = (item.mime_type or "").lower().strip()
        if mime.startswith(BINARY_MIME_PREFIXES):
            parts.append(types.Part.from_bytes(data=raw_bytes, mime_type=mime))
        else:
            decoded_text = raw_bytes.decode("utf-8", errors="replace")
            parts.append(
                types.Part.from_text(
                    text=f"[Attached File: {item.name}]\n```\n{decoded_text}\n```"
                )
            )

    prompt_text = (
        user_text
        if user_text
        else "Analyze the attached file(s) and give me your honest take."
    )
    parts.append(types.Part.from_text(text=prompt_text))
    return parts


def _call_gemini_sync(
    model_id: str,
    contents: list[types.Content],
    config: types.GenerateContentConfig,
):
    return client.models.generate_content(
        model=model_id,
        contents=contents,
        config=config,
    )


@app.post("/chat")
async def chat(
    req: ChatRequest,
    current_user: Annotated[PublicUser, Depends(get_current_user)],
):
    user_text = req.message.strip()
    if not user_text and not req.attachments:
        raise HTTPException(
            status_code=400,
            detail="Send a message or attach at least one file or image.",
        )

    notes = load_vibe_notes()
    notes_section = ""
    if notes:
        formatted_notes = "\n".join(f"- {n}" for n in notes[-25:])
        notes_section = f"\n\nSaved memory notes:\n{formatted_notes}"

    contents: list[types.Content] = []
    for turn in req.history[-16:]:
        role = "model" if turn.role in ("model", "assistant") else "user"
        if turn.text.strip():
            contents.append(
                types.Content(
                    role=role,
                    parts=[types.Part.from_text(text=turn.text)],
                )
            )

    contents.append(
        types.Content(
            role="user",
            parts=build_user_parts(user_text, req.attachments),
        )
    )

    user_context = f"\nActive signed-in user: {current_user.name} ({current_user.email})."
    config = types.GenerateContentConfig(
        system_instruction=BASE_SYSTEM_INSTRUCTION + user_context + notes_section,
        tools=ALL_TOOLS,
        temperature=0.85,
    )

    last_error = None
    for model_id in MODEL_CANDIDATES:
        try:
            response = await asyncio.wait_for(
                asyncio.to_thread(_call_gemini_sync, model_id, contents, config),
                timeout=PER_MODEL_TIMEOUT_SECONDS,
            )
            reply_text = (
                response.text
                or "My brain buffered on that one—try sending it again."
            )
            return {"reply": reply_text, "model_used": model_id}
        except asyncio.TimeoutError:
            last_error = f"{model_id} timed out after {PER_MODEL_TIMEOUT_SECONDS}s"
            continue
        except Exception as exc:
            last_error = exc
            err_str = str(exc)
            if (
                "503" in err_str
                or "UNAVAILABLE" in err_str
                or "429" in err_str
                or "DEADLINE_EXCEEDED" in err_str
                or "500" in err_str
            ):
                continue
            raise HTTPException(status_code=500, detail=f"Agent error: {exc}")

    raise HTTPException(
        status_code=503,
        detail=f"Models are slow or busy right now ({last_error}). Try again in a moment.",
    )