# SynthexAI 🤖

> Three Minds. One Answer.

A multi-LLM orchestration system that simultaneously queries **GPT-OSS 120B** and **Qwen 27B** (both on Groq) plus **Google Gemini**, filters outlier responses, and synthesizes one answer — with real-time web search, voice input, and image OCR.

---

## Demo Video

[![SynthexAI Demo](https://img.shields.io/badge/Watch%20Demo-Google%20Drive-blue?style=for-the-badge&logo=google-drive)](https://drive.google.com/file/d/1CxSyKJYE84QsYdbPnmZ9W3nEXuejvZSc/view?usp=sharing)

> Click the badge above to watch the full demo video.

**Live demo:** the AWS EC2 deployment has been taken down (free tier ended). Watch the demo video above, or run the project locally with the steps below.

---

## Features

- **Multi-LLM Parallel Calls** — GPT-OSS 120B, Qwen 27B (via Groq) and Gemini queried simultaneously with asyncio
- **Real-time Web Search** — Tavily integration for live internet data
- **Outlier Filtering** — Detects and discards anomalous responses
- **Response Synthesis** — Lead model merges the best answers into one
- **Voice Input** — Groq Whisper for speech-to-text
- **Image OCR + Description** — Gemini Vision extracts text from images and describes what the image shows
- **Guardrails** — Pre-filter for harmful queries
- **Model Agreement Indicator** — Shows how many models answered successfully
- **Source Display** — Real web sources shown with every answer
- **Streaming Answers** — Responses stream in token by token, with a stop button
- **Markdown Rendering** — Formatted answers, tables and code blocks with copy buttons
- **Floating Widget or Full Screen** — Draggable, resizable chat window, or switch to full-page mode; New chat button resets the conversation

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python, FastAPI, asyncio |
| LLM 1 | Groq — GPT-OSS 120B |
| LLM 2 | Groq — Qwen 27B |
| LLM 3 | Google Gemini (Flash) |
| Web Search | Tavily API |
| Voice Input | Groq Whisper Large V3 |
| OCR / Image understanding | Gemini Vision |
| Frontend | HTML, CSS, JavaScript |

---

## Setup

### 1. Clone the repo
```bash
git clone https://github.com/abhinavchaudharyin/SynthexAI.git
cd SynthexAI
```

### 2. Install dependencies
```bash
pip install -r requirements.txt
```

### 3. Add API Keys
Create a `.env` file in the root:

```
GROQ_API_KEY=your_key
GEMINI_API_KEY=your_key
TAVILY_API_KEY=your_key
```

Optional: override model names if a provider retires one.

```
GROQ_MODEL=openai/gpt-oss-120b
GROQ_QWEN_MODEL=qwen/qwen3.8-27b
GEMINI_MODEL=gemini-3-flash-preview
```

All three providers offer a free tier, so no paid plan is needed. Free limits change, so check each provider's current limits.

### 4. Run backend
```bash
cd backend
uvicorn main:app --reload --port 8000
```

### 5. Open frontend
Open `frontend/index.html` in your browser, or serve the folder:

```bash
cd frontend
python -m http.server 5500
```
then visit `http://localhost:5500`.

---

## Architecture

```
User Query
    ↓
Guardrails Check
    ↓
Tavily Web Search
    ↓
Parallel LLM Calls (GPT-OSS + Qwen + Gemini)
    ↓
Outlier Filter
    ↓
Synthesis (Lead Model)
    ↓
Final Answer (streamed)
```

---

## Author

**Abhinav Kumar Chaudhary**
- GitHub: [@abhinavchaudharyin](https://github.com/abhinavchaudharyin)
- LinkedIn: [abhinavchaudharyin](https://linkedin.com/in/abhinavchaudharyin)