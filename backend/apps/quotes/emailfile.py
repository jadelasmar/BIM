"""Reads one saved or dragged email file (.eml, or Outlook's .msg) into the
same QuotationEmail the mailbox reader produces. The file is parsed in memory
only; a malformed or hostile file ends in EmailFileError, never a crash."""

import email
import re
from datetime import datetime
from email import policy
from email.utils import getaddresses, parseaddr, parsedate_to_datetime

from django.utils import timezone

from .mailbox import (
    QuotationEmail,
    _received_at,
    _sender_address,
    is_quotation_filename,
    message_key,
    quotation_attachments,
)

MAX_EMAIL_FILE_BYTES = 25 * 1024 * 1024
UNREADABLE = "Could not read this file."


class EmailFileError(Exception):
    """The message is safe to show the user."""


def _clean(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _read_eml(data):
    message = email.message_from_bytes(data, policy=policy.default)
    return QuotationEmail(
        message_id=message_key(message),
        sender=_sender_address(message),
        subject=_clean(message.get("Subject", "")),
        received_at=_received_at(message),
        attachments=quotation_attachments(message),
    )


def _open_msg(data):
    import extract_msg

    return extract_msg.Message(data)


def _msg_date(value):
    if isinstance(value, datetime):
        result = value
    else:
        try:
            result = parsedate_to_datetime(str(value or ""))
        except (TypeError, ValueError, IndexError):
            return None
    if result is None:
        return None
    if timezone.is_naive(result):
        result = timezone.make_aware(result, timezone.get_current_timezone())
    return result


def _read_msg(data):
    msg = _open_msg(data)
    try:
        header = getattr(msg, "header", None)
        sender_text = _clean(msg.sender)
        if not sender_text and header is not None:
            sender_text = _clean(header.get("From", ""))
        addresses = getaddresses([sender_text])
        sender = addresses[0][1].strip().lower() if addresses else ""
        if "@" not in sender:
            # Exchange senders can be a directory path; the SMTP address is in the headers.
            sender = parseaddr(str(header.get("From", "")) if header is not None else "")[1].lower()
        subject = _clean(msg.subject)
        received_at = _msg_date(msg.date)
        # The same stable key as an .eml: the Message-ID if there is one, else a hash.
        headers = {
            "Message-ID": _clean(getattr(msg, "messageId", "") or (header.get("Message-ID", "") if header is not None else "")),
            "From": sender_text,
            "Date": str(msg.date or ""),
            "Subject": subject,
        }
        attachments = []
        for attachment in msg.attachments:
            name = (getattr(attachment, "longFilename", None) or getattr(attachment, "shortFilename", None) or "").strip()
            content = getattr(attachment, "data", None)
            if not (is_quotation_filename(name) and name.lower().endswith(".pdf")):
                continue
            if isinstance(content, (bytes, bytearray)) and content:
                attachments.append((name, bytes(content)))
        return QuotationEmail(
            message_id=message_key(headers),
            sender=sender,
            subject=subject,
            received_at=received_at,
            attachments=attachments,
        )
    finally:
        try:
            msg.close()
        except Exception:
            pass


def read_email_file(filename, data):
    """QuotationEmail for an .eml or .msg file, or None for another kind of file.
    Raises EmailFileError if it is too large or cannot be read."""
    lowered = (filename or "").lower()
    if lowered.endswith(".eml"):
        reader = _read_eml
    elif lowered.endswith(".msg"):
        reader = _read_msg
    else:
        return None
    if len(data) > MAX_EMAIL_FILE_BYTES:
        raise EmailFileError("This file is larger than 25 MB and was not read.")
    try:
        return reader(data)
    except EmailFileError:
        raise
    except Exception as exc:
        raise EmailFileError(UNREADABLE) from exc
