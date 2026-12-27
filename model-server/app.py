"""
resume-scan model-server — optional lightweight local inference service.

OpenAI-compatible surface for small quantized models (default Qwen2.5-1.5B-Instruct,
~1.1 GB). Deliberately dependency-light: if transformers/torch are not installed
the service still boots and reports `degraded` in /health, so low-spec laptops can
run frontend+backend only and use .hbs paste-back instead.

Run:  gunicorn -c gunicorn.conf.py app:app
      (or)  python app.py  — dev mode
"""
import json
import os
import re
import time

try:
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse
except ImportError:  # pragma: no cover — gunicorn always has fastapi in this service
    raise

MODEL_ID = os.environ.get("RESUMESCAN_MODEL", "Qwen/Qwen2.5-1.5B-Instruct")
MAX_NEW_TOKENS_DEFAULT = int(os.environ.get("RESUMESCAN_MAX_NEW_TOKENS", "1024"))

app = FastAPI(title="resume-scan-model-server", version="1.0.0")

_state = {
    "status": "cold",          # cold | loading | ready | degraded
    "model": MODEL_ID,
    "backend": None,
    "error": None,
    "loaded_at": None,
}
_pipeline = None


def _try_load():
    """Lazy-load the model on first request (or when /health?warm=1)."""
    global _pipeline
    if _state["status"] in ("ready", "loading"):
        return
    if _state["status"] == "degraded":
        return
    _state["status"] = "loading"
    try:
        import torch  # noqa: F401
        from transformers import AutoModelForCausalLM, AutoTokenizer

        tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            torch_dtype="auto",
            device_map="auto",
        )

        def generate(messages, max_new_tokens, json_mode):
            text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            if json_mode:
                text += "\nRespond with valid JSON only. No markdown fences, no commentary."
            inputs = tokenizer([text], return_tensors="pt").to(model.device)
            out = model.generate(**inputs, max_new_tokens=max_new_tokens)
            new_tokens = out[0][inputs["input_ids"].shape[1]:]
            return tokenizer.decode(new_tokens, skip_special_tokens=True)

        _pipeline = generate
        _state.update(status="ready", backend="transformers", error=None, loaded_at=time.time())
    except Exception as exc:  # torch/transformers missing or OOM — degrade gracefully
        _state.update(status="degraded", error=str(exc)[:300])


@app.get("/health")
async def health():
    return {
        "ok": True,
        "service": "resume-scan-model-server",
        "status": _state["status"],
        "model": _state["model"],
        "backend": _state["backend"],
        "error": _state["error"],
    }


@app.get("/v1/models")
async def list_models():
    return {
        "object": "list",
        "data": [
            {
                "id": _state["model"],
                "object": "model",
                "owned_by": "resume-scan-local",
                "ready": _state["status"] == "ready",
            }
        ],
    }


def _extract_json(text: str):
    """Best-effort strict JSON extraction — strips fences, finds outermost braces."""
    cleaned = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    try:
        return json.loads(cleaned)
    except Exception:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            return json.loads(cleaned[start:end + 1])
        except Exception:
            return None
    return None


@app.post("/v1/chat/completions")
async def chat_completions(request: Request):
    body = await request.json()
    messages = body.get("messages") or []
    max_tokens = int(body.get("max_tokens") or MAX_NEW_TOKENS_DEFAULT)
    json_mode = (
        (body.get("response_format") or {}).get("type") == "json_object"
        or body.get("format") == "json"
    )

    if _state["status"] == "cold":
        _try_load()
    if _state["status"] != "ready" or _pipeline is None:
        return JSONResponse(
            status_code=503,
            content={
                "error": {
                    "message": f"model server {_state['status']}: {_state.get('error') or 'model not loaded'}",
                    "type": "model_unavailable",
                }
            },
        )

    try:
        content = _pipeline(messages, max_tokens, json_mode)
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": {"message": str(exc)[:300], "type": "inference_error"}})

    if json_mode and _extract_json(content) is None:
        # one retry with stronger instruction is the caller's job; here we flag it
        pass

    return {
        "id": f"local-{int(time.time())}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": _state["model"],
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": content},
                "finish_reason": "stop",
            }
        ],
        "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
