import os
import logging
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()
logger = logging.getLogger(__name__)

# Same Gemini key + model as llm_handler.py (change GEMINI_MODEL in .env if it gets retired)
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
MODEL = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview")

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}

PROMPT = """Analyze this image and reply in exactly this format:

DESCRIPTION:
A clear 2-4 sentence description of what the image shows (type of image: document,
screenshot, photo, diagram, chart etc., the main subject, and any important details).

EXTRACTED TEXT:
ALL text visible in the image, copied exactly as written, keeping the original order and
line breaks. If the image contains no text, write: No text found.

Do not add anything else."""


def extract_text_from_image(image_bytes: bytes, mime_type: str = "image/jpeg") -> dict:
    """
    Image se text extract karta hai AND image ke baare mein batata hai.

    Returns:
        {"success": True, "text": "<description + extracted text>"}
        {"success": False, "text": "", "error": "..."}

    `text` mein dono cheezein hoti hain (description + extracted text), taaki
    main.py / frontend mein koi change na karna pade aur LLMs ko pura image context mile.
    """
    try:
        if mime_type not in ALLOWED_MIME:
            mime_type = "image/jpeg"

        response = client.models.generate_content(
            model=MODEL,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                PROMPT,
            ],
        )

        result = (response.text or "").strip()
        if not result:
            return {"success": False, "text": "", "error": "Model returned an empty response"}

        return {"success": True, "text": result}

    except Exception as e:
        logger.error(f"OCR error: {e}")
        return {"success": False, "text": "", "error": str(e)}