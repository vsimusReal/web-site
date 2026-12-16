import os
import smtplib
import ssl

from email.message import EmailMessage

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, EmailStr

# Загружаем настройки из .env
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(
    title="Teamspace Email Service",
    description="Сервис отправки писем для Teamspace",
    version="1.0.0"
)

# Получаем секретные настройки
GMAIL_ADDRESS = os.getenv("GMAIL_ADDRESS")
LOCAL_SMTP = os.getenv("LOCAL_SMTP")
GMAIL_APP_PASSWORD = os.getenv("GMAIL_APP_PASSWORD")
INTERNAL_API_TOKEN = os.getenv("INTERNAL_API_TOKEN")


# Модель входящего запроса
class EmailRequest(BaseModel):
    email: EmailStr
    code: str


# Проверка работы сервиса
@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "email-service"
    }


# Отправка письма с кодом подтверждения
@app.post("/send-verification-email")
def send_verification_email(
    data: EmailRequest,
    x_internal_token: str = Header()
):
    # Проверяем секретный ключ Go
    if not INTERNAL_API_TOKEN:
        raise HTTPException(
            status_code=500,
            detail="Internal token is not configured"
        )

    if x_internal_token != INTERNAL_API_TOKEN:
        raise HTTPException(
            status_code=403,
            detail="Forbidden"
        )

    # Проверяем настройки Gmail
    if not LOCAL_SMTP and (not GMAIL_ADDRESS or not GMAIL_APP_PASSWORD):
        raise HTTPException(
            status_code=500,
            detail="Gmail is not configured"
        )

    # Создаём письмо
    message = EmailMessage()

    message["Subject"] = "Подтверждение электронной почты"
    message["From"] = GMAIL_ADDRESS or "nodus@localhost"
    message["To"] = str(data.email)

    message.set_content(
        f"""
Здравствуйте!

Ваш код подтверждения: {data.code}

Введите его в приложении.

Если вы не регистрировались, проигнорируйте это письмо.
"""
    )

    # Отправляем письмо через Gmail SMTP
    try:
        if LOCAL_SMTP:
            host, port = LOCAL_SMTP.split(":")
            with smtplib.SMTP(host, int(port), timeout=10) as smtp:
                smtp.send_message(message)
            return {"message": "verification email sent"}
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20, context=ssl.create_default_context()) as smtp:
            smtp.login(
                GMAIL_ADDRESS,
                GMAIL_APP_PASSWORD.replace(" ", "")
            )
            smtp.send_message(message)

    except Exception as e:
        print("SMTP ERROR:", type(e).__name__, getattr(e, "smtp_code", ""))
        raise HTTPException(
            status_code=502,
            detail="Could not send email"
        )

    return {
        "message": "verification email sent"
    }
