"""SMTP email delivery helper for Calibo AttendEase password resets.

Reads SMTP settings strictly from environment variables (backend/.env) and
never hardcodes credentials or pretends an email was sent when unconfigured.
"""

from email.message import EmailMessage
from html import escape
import os
from pathlib import Path
import smtplib
import ssl

from dotenv import load_dotenv

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"


class EmailConfigurationError(RuntimeError):
    """Raised when required SMTP configuration variables are missing."""

    def __init__(self, missing_vars):
        self.missing_vars = list(missing_vars)
        joined = ", ".join(self.missing_vars)
        super().__init__(
            f"SMTP email delivery is not configured. Missing environment variable(s): {joined}."
        )


def _get_mail_settings():
    if ENV_PATH.exists():
        load_dotenv(ENV_PATH, override=False)

    mail_server = (os.getenv("MAIL_SERVER") or "").strip()
    raw_port = (os.getenv("MAIL_PORT") or "").strip()
    raw_tls = (os.getenv("MAIL_USE_TLS") or "true").strip().lower()
    mail_username = (os.getenv("MAIL_USERNAME") or "").strip()
    mail_password = os.getenv("MAIL_PASSWORD") or ""
    mail_sender = (os.getenv("MAIL_DEFAULT_SENDER") or mail_username).strip()
    frontend_url = (os.getenv("FRONTEND_URL") or "http://localhost:5173").strip()

    missing = []
    if not mail_server:
        missing.append("MAIL_SERVER")
    if not raw_port:
        missing.append("MAIL_PORT")
    if not mail_username:
        missing.append("MAIL_USERNAME")
    if not mail_password.strip():
        missing.append("MAIL_PASSWORD")
    if not mail_sender:
        missing.append("MAIL_DEFAULT_SENDER")

    if missing:
        raise EmailConfigurationError(missing)

    try:
        mail_port = int(raw_port)
        if mail_port <= 0 or mail_port > 65535:
            raise ValueError
    except ValueError as exc:
        raise EmailConfigurationError(["MAIL_PORT"]) from exc

    use_tls = raw_tls in ("1", "true", "yes", "on")
    return {
        "server": mail_server,
        "port": mail_port,
        "use_tls": use_tls,
        "username": mail_username,
        "password": mail_password,
        "sender": mail_sender,
        "frontend_url": frontend_url.rstrip("/"),
    }


def ensure_smtp_configured():
    """Validate SMTP configuration without opening a network connection."""
    return _get_mail_settings()


def send_password_reset_email(recipient_email, reset_link):
    """Send AttendEase password reset email via real SMTP."""
    cfg = _get_mail_settings()

    subject = "AttendEase – Password Reset Request"
    plain_body = (
        "Hello,\n\n"
        "We received a request to reset your AttendEase account password.\n"
        "Click the link below to create a new password.\n\n"
        f"Reset Password: {reset_link}\n\n"
        "This link expires in 15 minutes and can only be used once.\n"
        "If you did not request this change, you can safely ignore this email.\n\n"
        "Regards,\n"
        "AttendEase Team\n"
    )

    safe_link = escape(reset_link, quote=True)
    html_body = f"""<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#f7f6fc;font-family:Inter,Arial,sans-serif;color:#1a1429;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e9e4f5;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:22px 28px;background:#1e113a;color:#ffffff;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#c4b5fd;font-weight:700;">Calibo AI Academy</div>
        <div style="font-size:20px;font-weight:700;margin-top:4px;">AttendEase</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 14px;font-size:15px;">Hello,</p>
        <p style="margin:0 0 14px;font-size:14.5px;line-height:1.6;color:#3f3856;">
          We received a request to reset your AttendEase account password.<br />
          Click the button below to create a new password.
        </p>
        <p style="margin:24px 0;">
          <a href="{safe_link}" style="display:inline-block;padding:12px 24px;background:#6d28d9;color:#ffffff;text-decoration:none;font-weight:600;font-size:14.5px;border-radius:10px;">
            Reset Password
          </a>
        </p>
        <p style="margin:0 0 10px;font-size:13.5px;line-height:1.55;color:#5c5470;">
          This link expires in <strong>15 minutes</strong> and can only be used once.
        </p>
        <p style="margin:0 0 20px;font-size:13.5px;line-height:1.55;color:#5c5470;">
          If you did not request this change, you can safely ignore this email.
        </p>
        <p style="margin:0;font-size:14px;color:#1a1429;">
          Regards,<br />
          <strong>AttendEase Team</strong>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>"""

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = cfg["sender"]
    msg["To"] = recipient_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    ssl_context = ssl.create_default_context()
    if cfg["port"] == 465 and not cfg["use_tls"]:
        with smtplib.SMTP_SSL(
            cfg["server"], cfg["port"], timeout=15, context=ssl_context
        ) as smtp:
            smtp.login(cfg["username"], cfg["password"])
            smtp.send_message(msg)
    else:
        with smtplib.SMTP(cfg["server"], cfg["port"], timeout=15) as smtp:
            smtp.ehlo()
            if cfg["use_tls"]:
                smtp.starttls(context=ssl_context)
                smtp.ehlo()
            smtp.login(cfg["username"], cfg["password"])
            smtp.send_message(msg)
