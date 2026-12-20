"""Reads quotation emails from one IMAP folder, read-only.

The folder is selected read-only and every fetch uses BODY.PEEK, so no mail is
ever marked read, flagged, moved or deleted. The IMAP connection is made by a
factory the command receives, so tests use a fake and never reach a server.
"""

import email
import hashlib
import imaplib
import re
import ssl
from dataclasses import dataclass, field
from email import policy
from email.utils import getaddresses, parsedate_to_datetime

from django.conf import settings
from django.utils import timezone


@dataclass
class ImapSettings:
    enabled: bool = False
    host: str = ""
    port: int = 993
    user: str = ""
    password: str = ""
    folder: str = ""
    senders: list = field(default_factory=list)

    @classmethod
    def from_settings(cls):
        return cls(
            enabled=settings.BIM_IMAP_ENABLED,
            host=settings.BIM_IMAP_HOST,
            port=settings.BIM_IMAP_PORT,
            user=settings.BIM_IMAP_USER,
            password=settings.BIM_IMAP_PASSWORD,
            folder=settings.BIM_IMAP_FOLDER,
            senders=[sender.lower() for sender in settings.BIM_IMAP_ACCEPTED_SENDERS],
        )

    def missing(self):
        """The names of the settings still empty (never their values)."""
        names = {
            "BIM_IMAP_HOST": self.host,
            "BIM_IMAP_USER": self.user,
            "BIM_IMAP_PASSWORD": self.password,
            "BIM_IMAP_FOLDER": self.folder,
            "BIM_IMAP_ACCEPTED_SENDERS": self.senders,
        }
        return [name for name, value in names.items() if not value]


def connect_imap(host, port):
    return imaplib.IMAP4_SSL(host, port, ssl_context=ssl.create_default_context(), timeout=60)


class MailboxError(Exception):
    pass


@dataclass
class QuotationEmail:
    message_id: str
    sender: str
    subject: str
    received_at: object
    attachments: list  # [(filename, bytes)], kept in memory only


def _check(response, what):
    status, data = response
    if status != "OK":
        raise MailboxError(f"The mail server refused to {what}.")
    return data


def _quote_folder(name):
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _fetched_bytes(data):
    """The message bytes inside an imaplib FETCH answer."""
    for item in data or ():
        if isinstance(item, tuple) and len(item) > 1:
            return item[1]
    return b""


def _sender_address(message):
    addresses = getaddresses([str(message.get("From", ""))])
    return addresses[0][1].strip().lower() if addresses else ""


def message_key(message):
    """The Message-ID, or a stable stand-in for a message without one."""
    message_id = " ".join(str(message.get("Message-ID", "")).split())
    if message_id:
        return message_id[:500]
    digest = hashlib.sha256(
        "|".join(str(message.get(name, "")) for name in ("From", "Date", "Subject")).encode("utf8")
    ).hexdigest()
    return f"<no-message-id-{digest}>"


def _received_at(message):
    try:
        value = parsedate_to_datetime(str(message.get("Date", "")))
    except (TypeError, ValueError, IndexError):
        return None
    if value is None:
        return None
    if timezone.is_naive(value):
        value = timezone.make_aware(value, timezone.get_current_timezone())
    return value


# "quotation", "quote", a quote number such as LB-Q-3985 or QT26-7635.1. An invoice
# PDF has none of these in its name.
QUOTATION_FILENAME = re.compile(r"quotation|quote|(?<![a-z0-9])[a-z]{1,4}-q-\d|^qt\d", re.IGNORECASE)


def is_quotation_filename(filename):
    return bool(QUOTATION_FILENAME.search((filename or "").strip()))


def quotation_attachments(message):
    """[(filename, bytes)] for PDF attachments whose name looks like a quotation's."""
    found = []
    for part in message.walk():
        if part.is_multipart():
            continue
        filename = (part.get_filename() or "").strip()
        lowered = filename.lower()
        if not is_quotation_filename(filename):
            continue
        if not (lowered.endswith(".pdf") or part.get_content_type() == "application/pdf"):
            continue
        payload = part.get_payload(decode=True)
        if payload:
            found.append((filename, payload))
    return found


def read_quotation_emails(client, folder, senders, since, skip_message_id=lambda key: False):
    """Yield QuotationEmail for mail in `folder` from one of `senders` since the
    given date, with at least one quotation PDF. `skip_message_id(key)` is asked
    first from the headers alone, so known mail is never downloaded again."""
    _check(client.select(_quote_folder(folder), readonly=True), "open the folder")
    since_text = since.strftime("%d-%b-%Y")
    uids = set()
    for sender in senders:
        data = _check(client.uid("SEARCH", None, "FROM", f'"{sender}"', "SINCE", since_text), "search")
        for chunk in data or ():
            uids.update((chunk or b"").split())
    for uid in sorted(uids, key=lambda value: int(value)):
        headers = _check(
            client.uid("FETCH", uid, "(BODY.PEEK[HEADER.FIELDS (MESSAGE-ID FROM SUBJECT DATE)])"),
            "read a message header",
        )
        head = email.message_from_bytes(_fetched_bytes(headers), policy=policy.default)
        # IMAP's FROM search matches parts of an address: check it exactly.
        if _sender_address(head) not in senders:
            continue
        key = message_key(head)
        if skip_message_id(key):
            continue
        body = _check(client.uid("FETCH", uid, "(BODY.PEEK[])"), "read a message")
        message = email.message_from_bytes(_fetched_bytes(body), policy=policy.default)
        attachments = quotation_attachments(message)
        if not attachments:
            continue
        yield QuotationEmail(
            message_id=key,
            sender=_sender_address(message),
            subject=re.sub(r"\s+", " ", str(message.get("Subject", ""))).strip(),
            received_at=_received_at(message),
            attachments=attachments,
        )
