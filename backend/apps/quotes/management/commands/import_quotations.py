"""Reads accounting's quotation emails and turns them into client requests, or
keeps them on the Incoming quotations page for review.

Off unless BIM_IMAP_ENABLED is set; meant to run on production only, every few
minutes from a Windows scheduled task (see docs/Development.md). The mailbox is
opened read-only: no mail is ever marked, moved or deleted.
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, transaction
from django.utils import timezone

import email
from email import policy
from pathlib import Path

from ...mailbox import (
    ImapSettings,
    MailboxError,
    QuotationEmail,
    _received_at,
    _sender_address,
    connect_imap,
    message_key,
    quotation_attachments,
    read_quotation_emails,
)
from ...pdf_text import PdfTextError, extract_pdf_text
from ...services import OUTCOME_CREATED, import_quotation, message_already_imported

logger = logging.getLogger("apps.quotes.import")

DEFAULT_DAYS = 14


class Command(BaseCommand):
    help = "Import accounting's quotation emails (read-only IMAP; off unless BIM_IMAP_ENABLED)."

    # Replaced in tests by a fake: (host, port) -> IMAP client.
    imap_factory = staticmethod(connect_imap)

    def add_arguments(self, parser):
        parser.add_argument(
            "--days",
            type=int,
            default=DEFAULT_DAYS,
            help=f"Look at mail from the last N days (default {DEFAULT_DAYS}).",
        )
        parser.add_argument(
            "--from-folder",
            dest="from_folder",
            help="Rehearsal: import saved .eml files from this folder instead of the mailbox (no login, any sender).",
        )

    def _say(self, text, level=logging.INFO):
        logger.log(level, text)
        self.stdout.write(text)

    def _read_folder(self, folder):
        """QuotationEmail for each saved .eml file with a quotation PDF."""
        path = Path(folder)
        if not path.is_dir():
            raise CommandError(f"Folder not found: {folder}")
        for eml in sorted(path.glob("*.eml")):
            message = email.message_from_bytes(eml.read_bytes(), policy=policy.default)
            key = message_key(message)
            attachments = quotation_attachments(message)
            if not attachments or message_already_imported(key):
                continue
            yield QuotationEmail(
                message_id=key,
                sender=_sender_address(message),
                subject=" ".join(str(message.get("Subject", "")).split()),
                received_at=_received_at(message),
                attachments=attachments,
            )

    def handle(self, *args, **options):
        if options.get("from_folder"):
            counts = {"created": 0, "pending": 0, "skipped": 0, "failed": 0}
            for mail in self._read_folder(options["from_folder"]):
                self._import_mail(mail, counts)
            self._say(
                "Quotation import (folder): {created} request(s) created, {pending} waiting for review, "
                "{skipped} already imported, {failed} failed.".format(**counts)
            )
            return
        config = ImapSettings.from_settings()
        if not config.enabled:
            self._say("Quotation import is off (BIM_IMAP_ENABLED is not set). No mail was read.")
            return
        missing = config.missing()
        if missing:
            raise CommandError(
                "Quotation import is on but not configured; missing: " + ", ".join(missing) + ". No mail was read."
            )

        since = timezone.localdate() - timedelta(days=max(options["days"], 1))
        counts = {"created": 0, "pending": 0, "skipped": 0, "failed": 0}
        try:
            client = self.imap_factory(config.host, config.port)
        except OSError as exc:
            raise CommandError(f"Could not connect to the mail server ({exc.__class__.__name__}).") from exc
        try:
            try:
                client.login(config.user, config.password)
            except Exception as exc:
                raise CommandError("The mail server refused the login.") from exc
            emails = read_quotation_emails(
                client, config.folder, config.senders, since, skip_message_id=message_already_imported
            )
            for mail in emails:
                self._import_mail(mail, counts)
        except MailboxError as exc:
            raise CommandError(str(exc)) from exc
        finally:
            try:
                client.logout()
            except Exception:
                pass
        self._say(
            "Quotation import: {created} request(s) created, {pending} waiting for review, "
            "{skipped} already imported, {failed} failed.".format(**counts)
        )

    def _import_mail(self, mail, counts):
        """One email's quotation PDFs are kept all together or not at all: the
        next run skips an email it already knows, so if one PDF fails the others
        are rolled back and the whole email is read again next time."""
        results = []
        with transaction.atomic():
            for filename, data in mail.attachments:
                label = f"{mail.message_id} {filename}"
                results.append((label, *self._import_one(mail, label, filename, data)))
            failed = any(kind == "failed" for _label, kind, _text in results)
            if failed:
                transaction.set_rollback(True)
        for label, kind, text in results:
            if kind == "failed":
                counts["failed"] += 1
                self.stderr.write(f"{label}: failed; it will be tried again on the next run.")
            elif failed:
                self._say(f"{label}: not kept; the email will be read again on the next run.")
            else:
                counts[kind] += 1
                self._say(f"{label}: {text}")

    def _import_one(self, mail, label, filename, data):
        """Imports one PDF; returns (counts key, what happened)."""
        # The PDF is read in memory only; just its parsed text goes further.
        limit_mb = settings.BIM_IMAP_MAX_ATTACHMENT_MB
        try:
            if len(data) > limit_mb * 1024 * 1024:
                # Too large to hand to the parser; it waits for review.
                logger.warning("Quotation %s is over %s MB; not read.", label, limit_mb)
                text, problem = None, f"The PDF is larger than {limit_mb} MB and was not read."
            else:
                text, problem = extract_pdf_text(data), ""
        except PdfTextError as exc:
            text, problem = None, str(exc)
        except Exception:
            logger.exception("Quotation import failed for %s", label)
            return "failed", ""
        try:
            outcome, quotation = import_quotation(
                message_id=mail.message_id,
                attachment_name=filename,
                sender=mail.sender,
                subject=mail.subject,
                received_at=mail.received_at,
                text=text,
                problem=problem,
            )
        except IntegrityError:
            # Another run imported it at the same moment.
            return "skipped", "already imported."
        except Exception:
            logger.exception("Quotation import failed for %s", label)
            return "failed", ""
        if outcome == OUTCOME_CREATED:
            return "created", f"created {quotation.client_request.request_number}."
        if quotation is not None:
            return "pending", f"waiting for review ({quotation.problem})."
        return "skipped", f"already imported ({outcome.replace('_', ' ')})."
