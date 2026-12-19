"""Reads accounting's quotation emails and turns them into client requests, or
keeps them on the Incoming quotations page for review.

Off unless BIM_IMAP_ENABLED is set; meant to run on production only, every few
minutes from a Windows scheduled task (see docs/Development.md). The mailbox is
opened read-only: no mail is ever marked, moved or deleted.
"""

import logging
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError
from django.utils import timezone

from ...mailbox import ImapSettings, MailboxError, connect_imap, read_quotation_emails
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

    def _say(self, text, level=logging.INFO):
        logger.log(level, text)
        self.stdout.write(text)

    def handle(self, *args, **options):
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
                for filename, data in mail.attachments:
                    self._import_one(mail, filename, data, counts)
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

    def _import_one(self, mail, filename, data, counts):
        label = f"{mail.message_id} {filename}"
        # The PDF is read in memory only; just its parsed text goes further.
        try:
            text, problem = extract_pdf_text(data), ""
        except PdfTextError as exc:
            text, problem = None, str(exc)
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
            counts["skipped"] += 1
            self._say(f"{label}: already imported.")
            return
        except Exception:
            counts["failed"] += 1
            logger.exception("Quotation import failed for %s", label)
            self.stderr.write(f"{label}: failed; it will be tried again on the next run.")
            return
        if outcome == OUTCOME_CREATED:
            counts["created"] += 1
            self._say(f"{label}: created {quotation.client_request.request_number}.")
        elif quotation is not None:
            counts["pending"] += 1
            self._say(f"{label}: waiting for review ({quotation.problem}).")
        else:
            counts["skipped"] += 1
            self._say(f"{label}: already imported ({outcome.replace('_', ' ')}).")
