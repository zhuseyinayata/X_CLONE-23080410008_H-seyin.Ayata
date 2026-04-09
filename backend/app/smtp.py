import os
import random
import string
import smtplib
import logging
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

log = logging.getLogger("xclone.smtp")

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "").replace(" ", "")
SMTP_FROM = os.getenv("SMTP_FROM", "")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() == "true"


def generate_code(length: int = 6) -> str:
    return "".join(random.choices(string.digits, k=length))


def send_verification_email(to_email: str, code: str, display_name: str) -> bool:
    if not SMTP_HOST:
        log.warning("SMTP not configured — verification code for %s: %s", to_email, code)
        return True

    subject = "XClone - E-posta Doğrulama Kodu"
    html = f"""
    <div style="font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #000; color: #e7e9ea;">
        <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="font-size: 32px; margin: 0;">𝕏</h1>
        </div>
        <h2 style="font-size: 20px; margin-bottom: 8px;">Merhaba {display_name},</h2>
        <p style="color: #71767b; font-size: 15px; line-height: 1.5;">
            XClone hesabını doğrulamak için aşağıdaki kodu kullan:
        </p>
        <div style="background: #16181c; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
            <span style="font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #1d9bf0;">{code}</span>
        </div>
        <p style="color: #71767b; font-size: 13px;">
            Bu kodu kimseyle paylaşma. Kod 10 dakika geçerlidir.
        </p>
        <hr style="border: none; border-top: 1px solid #2f3336; margin: 24px 0;" />
        <p style="color: #71767b; font-size: 12px; text-align: center;">
            Bu e-postayı sen talep etmediysen, lütfen dikkate alma.
        </p>
    </div>
    """

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = SMTP_FROM or SMTP_USER
    msg["To"] = to_email
    msg.attach(MIMEText(f"XClone doğrulama kodun: {code}", "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))

    try:
        server = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10)
        server.ehlo()
        if SMTP_USE_TLS:
            server.starttls()
            server.ehlo()
        if SMTP_USER and SMTP_PASS:
            log.info("SMTP login with user=%s pass_len=%d", SMTP_USER, len(SMTP_PASS))
            server.login(SMTP_USER, SMTP_PASS)
        server.sendmail(msg["From"], [to_email], msg.as_string())
        server.quit()
        log.info("Verification email sent to %s", to_email)
        return True
    except Exception as e:
        log.error("Failed to send email to %s: %s", to_email, e)
        return False
