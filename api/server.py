import os
import base64
from pathlib import Path
from fastapi import FastAPI, Depends, UploadFile, File, Form
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fastapi_clerk_auth import ClerkConfig, ClerkHTTPBearer, HTTPAuthorizationCredentials
from groq import Groq

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

clerk_config = ClerkConfig(jwks_url=os.getenv("CLERK_JWKS_URL"))
clerk_guard = ClerkHTTPBearer(clerk_config)

# ─────────────────────────────────────────────
# Shared utility
# ─────────────────────────────────────────────

def encode_image(image_bytes: bytes, media_type: str) -> dict:
    base64_image = base64.b64encode(image_bytes).decode("utf-8")
    return {
        "type": "image_url",
        "image_url": {"url": f"data:{media_type};base64,{base64_image}"}
    }

# ─────────────────────────────────────────────
# API 1: Digitize prescription
# ─────────────────────────────────────────────

digitize_system_prompt = """
You are a medical AI assistant that helps patients understand their prescriptions in simple, clear language.
Given an image of a handwritten prescription, extract and structure the information.

IMPORTANT INSTRUCTIONS FOR READING:
- Read all handwritten text very carefully, character by character
- For patient names and doctor names, be especially careful — re-read them twice before writing
- If you are unsure about a word, add "(unclear)" next to it rather than guessing
- Do not paraphrase or substitute names — transcribe exactly what is written

Reply with exactly three sections with these exact headings:

### What Your Doctor Found & Prescribed
(Write 1-3 sentences in simple, warm language from the patient's perspective. 
Example: "You visited Dr. X on [date] for [condition]. Your doctor has prescribed [treatment/medicines] to help you recover.")

### Your Doctor's Advice
(Extract and list all instructions, treatments, exercises, therapies, and follow-up visit recommendations.
Use clear bullet points. Include dosage, frequency, and duration for each medicine or treatment.
Flag any drug interaction warnings here if relevant.)

### For Your Pharmacist
(A clean, structured summary of all medicines with name, dosage, frequency, and duration in a simple list.
If no medicines are prescribed, state that clearly and list any non-medication treatments instead.)
"""

@app.post("/api/prescription/digitize")
async def digitize_prescription(
    file: UploadFile = File(...),
    creds: HTTPAuthorizationCredentials = Depends(clerk_guard),
):
    user_id = creds.decoded["sub"]
    client = Groq()

    image_bytes = await file.read()
    media_type = file.content_type or "image/jpeg"

    prompt = [
        {"role": "system", "content": digitize_system_prompt},
        {
            "role": "user",
            "content": [
                encode_image(image_bytes, media_type),
                {"type": "text", "text": "Please digitize this handwritten prescription."},
            ],
        },
    ]

    stream = client.chat.completions.create(
        model="meta-llama/llama-4-scout-17b-16e-instruct",
        messages=prompt,
        stream=True,
    )

    def event_stream():
        for chunk in stream:
            text = chunk.choices[0].delta.content
            if text:
                lines = text.split("\n")
                for line in lines[:-1]:
                    yield f"data: {line}\n\n"
                    yield "data:  \n"
                yield f"data: {lines[-1]}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ─────────────────────────────────────────────
# API 2: Q&A about the prescription
# ─────────────────────────────────────────────

qna_system_prompt = """
You are a helpful medical AI assistant. The user has uploaded a prescription image
and is asking a question about it.

Answer clearly and safely. Always:
- Be specific to the medicines visible in the prescription
- Add a disclaimer to consult their doctor or pharmacist for medical decisions
- Keep answers concise and in patient-friendly language
"""

class QnARequest(BaseModel):
    question: str
    prescription_context: str  # digitized text from API 1, passed by frontend

@app.post("/api/prescription/qna")
async def prescription_qna(
    file: UploadFile = File(...),
    question: str = Form(...),
    creds: HTTPAuthorizationCredentials = Depends(clerk_guard),
):
    user_id = creds.decoded["sub"]
    client = Groq()

    image_bytes = await file.read()
    media_type = file.content_type or "image/jpeg"

    prompt = [
        {"role": "system", "content": qna_system_prompt},
        {
            "role": "user",
            "content": [
                encode_image(image_bytes, media_type),
                {"type": "text", "text": f"Question about this prescription: {question}"},
            ],
        },
    ]

    stream = client.chat.completions.create(
        model="meta-llama/llama-4-scout-17b-16e-instruct",
        messages=prompt,
        stream=True,
    )

    def event_stream():
        for chunk in stream:
            text = chunk.choices[0].delta.content
            if text:
                lines = text.split("\n")
                for line in lines[:-1]:
                    yield f"data: {line}\n\n"
                    yield "data:  \n"
                yield f"data: {lines[-1]}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ─────────────────────────────────────────────
# Health check + static files — MUST BE LAST
# ─────────────────────────────────────────────

@app.get("/health")
def health_check():
    return {"status": "healthy"}

static_path = Path("static")
if static_path.exists():
    @app.get("/")
    async def serve_root():
        return FileResponse(static_path / "index.html")

    app.mount("/", StaticFiles(directory="static", html=True), name="static")
