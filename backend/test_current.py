import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))

async def main():
    # 1. Your real llm_handler: all three models
    try:
        from llm_handler import call_all_llms
        res = await call_all_llms("What is 2+2? Answer in one line.")
        for r in res:
            icon = "✅" if r["success"] else "❌"
            print(icon, r["model"], "->", (r["answer"] or r.get("reason", ""))[:120])
    except Exception as e:
        print("❌ llm_handler import/run failed:", e)

    # 2. Your real OCR handler (pass an image path as argument)
    if len(sys.argv) > 1:
        from ocr_handler import extract_text_from_image
        with open(sys.argv[1], "rb") as f:
            out = extract_text_from_image(f.read(), "image/png")
        print("✅ OCR" if out["success"] else "❌ OCR", "->", (out.get("text") or out.get("error"))[:200])
    else:
        print("⚪ OCR skipped (pass an image path to test it)")

asyncio.run(main())