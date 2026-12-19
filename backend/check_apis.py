"""
SynthexAI - check all external APIs in one go.

Put this in e:\SynthexAI\backend\check_apis.py and run:
    python backend/check_apis.py

Needs: pip install httpx python-dotenv
Reads keys from your .env. If your env variable names differ,
edit the KEYS dict below. A missing key is reported as SKIP.
"""
import os
import sys
import time

import httpx

try:
    from dotenv import load_dotenv
    for p in (".env", "backend/.env", "../.env"):
        if os.path.exists(p):
            load_dotenv(p)
            break
except ImportError:
    print("(python-dotenv not installed - using only system env vars)")

# ---- edit names here if yours differ -------------------------------------
KEYS = {
    "groq": ["GROQ_API_KEY"],
    "gemini": ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    "mistral": ["MISTRAL_API_KEY"],
    "tavily": ["TAVILY_API_KEY"],
    "elevenlabs": ["ELEVENLABS_API_KEY", "ELEVEN_API_KEY"],
    "openai": ["OPENAI_API_KEY"],
    "anthropic": ["ANTHROPIC_API_KEY"],
}

# Models your app uses. Deprecated names are the #1 reason things break.
MODELS = {
    "groq": os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile"),
    "gemini": os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
    "mistral": os.getenv("MISTRAL_MODEL", "mistral-small-latest"),
}

LIVE_URL = os.getenv("LIVE_URL", "http://13.127.17.170")
LOCAL_URL = os.getenv("LOCAL_URL", "http://127.0.0.1:8000")
# ---------------------------------------------------------------------------

client = httpx.Client(timeout=25)
results = []


def key(name):
    for var in KEYS[name]:
        if os.getenv(var):
            return os.getenv(var)
    return None


def record(name, status, detail=""):
    icon = {"OK": "✅", "FAIL": "❌", "SKIP": "⚪"}[status]
    print(f"{icon} {name:<22} {detail}")
    results.append((name, status))


def run(name, fn):
    t = time.time()
    try:
        detail = fn()
        record(name, "OK", f"{detail}  ({time.time() - t:.1f}s)")
    except Exception as e:
        record(name, "FAIL", str(e)[:220])


def need_key(name):
    k = key(name)
    if not k:
        record(name, "SKIP", f"no key found ({' / '.join(KEYS[name])})")
    return k


def check(r, what=""):
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}: {r.text[:180]}")
    return r


# ---------------- LLM providers ----------------
def groq():
    k = need_key("groq")
    if not k:
        return
    h = {"Authorization": f"Bearer {k}"}

    def chat():
        r = check(client.post(
            "https://api.groq.com/openai/v1/chat/completions", headers=h,
            json={"model": MODELS["groq"], "max_tokens": 20,
                  "messages": [{"role": "user", "content": "Say hi"}]}))
        return f"model {MODELS['groq']} replied"

    def models():
        r = check(client.get("https://api.groq.com/openai/v1/models", headers=h))
        ids = {m["id"] for m in r.json()["data"]}
        extra = [m for m in ("whisper-large-v3", "whisper-large-v3-turbo") if m in ids]
        return f"{len(ids)} models available; whisper: {extra or 'NONE FOUND'}"

    run("Groq chat", chat)
    run("Groq models/whisper", models)


def gemini():
    k = need_key("gemini")
    if not k:
        return
    h = {"x-goog-api-key": k}

    def chat():
        m = MODELS["gemini"]
        r = check(client.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
            headers=h, json={"contents": [{"parts": [{"text": "Say hi"}]}]}))
        return f"model {m} replied"

    run("Gemini chat", chat)


def mistral():
    k = need_key("mistral")
    if not k:
        return

    def chat():
        check(client.post(
            "https://api.mistral.ai/v1/chat/completions",
            headers={"Authorization": f"Bearer {k}"},
            json={"model": MODELS["mistral"], "max_tokens": 20,
                  "messages": [{"role": "user", "content": "Say hi"}]}))
        return f"model {MODELS['mistral']} replied"

    run("Mistral chat", chat)


def openai():
    k = need_key("openai")
    if not k:
        return

    def models():
        r = check(client.get("https://api.openai.com/v1/models",
                             headers={"Authorization": f"Bearer {k}"}))
        return f"key valid, {len(r.json()['data'])} models"

    run("OpenAI key", models)


def anthropic():
    k = need_key("anthropic")
    if not k:
        return

    def models():
        r = check(client.get("https://api.anthropic.com/v1/models",
                             headers={"x-api-key": k, "anthropic-version": "2023-06-01"}))
        return f"key valid, {len(r.json()['data'])} models"

    run("Anthropic key", models)


# ---------------- tools ----------------
def tavily():
    k = need_key("tavily")
    if not k:
        return

    def search():
        r = check(client.post("https://api.tavily.com/search",
                              headers={"Authorization": f"Bearer {k}"},
                              json={"query": "latest AI news", "max_results": 1}))
        return f"{len(r.json().get('results', []))} result(s)"

    run("Tavily search", search)


def elevenlabs():
    k = need_key("elevenlabs")
    if not k:
        return

    def models():
        r = check(client.get("https://api.elevenlabs.io/v1/models",
                             headers={"xi-api-key": k}))
        return f"key valid, {len(r.json())} models"

    run("ElevenLabs key", models)


# ---------------- your own backend ----------------
def backend(label, base):
    def ping():
        r = client.get(base, follow_redirects=True)
        if r.status_code >= 500:
            raise RuntimeError(f"HTTP {r.status_code}")
        return f"{base} reachable (HTTP {r.status_code})"

    def chat():
        r = check(client.post(f"{base}/chat", json={"message": "Say hi"}))
        return f"/chat OK, {len(r.text)} chars"

    run(f"{label} reachable", ping)
    run(f"{label} /chat", chat)


if __name__ == "__main__":
    print("\n=== SynthexAI API check ===\n")
    for fn in (groq, gemini, mistral, openai, anthropic, tavily, elevenlabs):
        fn()
    print()
    backend("Local backend", LOCAL_URL)   # start uvicorn first, else FAIL is expected
    backend("Live EC2", LIVE_URL)

    bad = [n for n, s in results if s == "FAIL"]
    print(f"\n{len(results) - len(bad)} passed/skipped, {len(bad)} failed")
    if bad:
        print("Fix these:", ", ".join(bad))
    sys.exit(1 if bad else 0)