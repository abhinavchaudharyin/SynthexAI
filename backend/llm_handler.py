import os
import re
import asyncio
import logging
from dotenv import load_dotenv
from groq import AsyncGroq
from google import genai
from google.genai import types

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Load environment variables
load_dotenv()

# Initialize clients
groq_client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY"))
gemini_client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

# Model names (override in .env if a model gets retired)
GROQ_GPT_OSS_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
GROQ_QWEN_MODEL = os.getenv("GROQ_QWEN_MODEL", "qwen/qwen3.8-27b")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview")

# Reasoning models can be slow, so give them more time
TIMEOUT = 30


def _clean(text: str) -> str:
    """Remove <think>...</think> reasoning blocks some models include."""
    if not text:
        return ""
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()


async def call_groq(messages: list, model: str, label: str) -> dict:
    """Call any chat model hosted on Groq."""
    try:
        logger.info(f"Calling {label}...")
        response = await asyncio.wait_for(
            groq_client.chat.completions.create(model=model, messages=messages),
            timeout=TIMEOUT,
        )
        return {
            "model": label,
            "success": True,
            "answer": _clean(response.choices[0].message.content),
        }
    except asyncio.TimeoutError:
        logger.warning(f"{label} request timed out")
        return {"model": label, "success": False, "answer": "", "reason": "Timeout"}
    except Exception as e:
        logger.error(f"{label} error: {e}")
        return {"model": label, "success": False, "answer": "", "reason": str(e)}


async def call_gemini(messages: list) -> dict:
    """Call Gemini, passing the system prompt (incl. search context) properly."""
    try:
        logger.info("Calling Gemini API...")

        system = "\n".join(m["content"] for m in messages if m["role"] == "system")
        contents = [
            types.Content(
                role="model" if m["role"] == "assistant" else "user",
                parts=[types.Part(text=m["content"])],
            )
            for m in messages
            if m["role"] != "system"
        ]

        response = await asyncio.wait_for(
            asyncio.to_thread(
                lambda: gemini_client.models.generate_content(
                    model=GEMINI_MODEL,
                    contents=contents,
                    config=types.GenerateContentConfig(system_instruction=system),
                )
            ),
            timeout=TIMEOUT,
        )
        return {"model": "Gemini", "success": True, "answer": response.text or ""}

    except asyncio.TimeoutError:
        logger.warning("Gemini request timed out")
        return {"model": "Gemini", "success": False, "answer": "", "reason": "Timeout"}
    except Exception as e:
        logger.error(f"Gemini error: {e}")
        return {"model": "Gemini", "success": False, "answer": "", "reason": str(e)}


async def call_all_llms(query: str, search_context: str = "", history: list = None) -> list:
    """
    Call all LLMs simultaneously with the given query.
    Returns a list of result dicts (same shape as before).
    """
    history = history or []

    system_msg = """You are SynthexAI — a powerful, intelligent assistant.
    Answer clearly, accurately and concisely.
    If search context is provided, use it for real time information."""

    if search_context:
        system_msg += f"\n\nReal-time web search results:\n{search_context}"

    messages = [{"role": "system", "content": system_msg}]
    messages += history
    messages.append({"role": "user", "content": query})

    logger.info(f"Calling all models with query: {query[:50]}...")

    results = await asyncio.gather(
        call_groq(messages, GROQ_GPT_OSS_MODEL, "Groq (GPT-OSS 120B)"),
        call_groq(messages, GROQ_QWEN_MODEL, "Groq (Qwen 27B)"),
        call_gemini(messages),
        return_exceptions=False,
    )

    return list(results)