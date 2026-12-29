"""Reads accounting's quotation emails and turns them into client requests, or
keeps them on the Incoming quotations page for review.

Off unless BIM_IMAP_ENABLED is set; meant to run on production only, every few
minutes from a Windows scheduled task (see docs/Development.md). The mailbox is
opened read-only: no mail is ever marked, moved or deleted.
"""

import logging
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from pathlib import Path

from ...emailfile import EmailFileError, read_email_file
from ...mailbox import ImapSettings, MailboxError, connect_imap, read_quotation_emails
from ...importer import import_email
from ...services import message_already_imported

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
            help="Rehearsal: import saved .eml / .msg files from this folder instead of the mailbox (no login, any sender).",
        )

    def _say(self, text, level=logging.INFO):
        logger.log(level, text)
        self.stdout.write(text)

    def _read_folder(self, folder, counts):
        """QuotationEmail for each saved .eml or .msg file with a PDF."""
        path = Path(folder)
        if not path.is_dir():
            raise CommandError(f"Folder not found: {folder}")
        files = sorted(file for file in path.iterdir() if file.suffix.lower() in (".eml", ".msg"))
        for file in files:
            try:
                mail = read_email_file(file.name, file.read_bytes())
            except (EmailFileError, OSError) as exc:
                counts["failed"] += 1
                self.stderr.write(f"{file.name}: {exc}")
                continue
            if mail is None or not mail.attachments or message_already_imported(mail.message_id):
                continue
            yield mail

    def handle(self, *args, **options):
        if options.get("from_folder"):
            counts = dict.fromkeys(("created", "pending", "no_hardware", "ignored", "skipped", "failed"), 0)
            for mail in self._read_folder(options["from_folder"], counts):
                self._import_mail(mail, counts)
            self._say(
                "Quotation import (folder): {created} request(s) created, {pending} waiting for review, "
                "{no_hardware} with nothing to order, {skipped} already imported, {failed} failed.".format(**counts)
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
        counts = dict.fromkeys(("created", "pending", "no_hardware", "ignored", "skipped", "failed"), 0)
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
            "{no_hardware} with nothing to order, {skipped} already imported, {failed} failed.".format(**counts)
        )

    def _import_mail(self, mail, counts):
        results = import_email(mail)
        for result in results:
            label = f"{mail.message_id} {result['attachment']}"
            kind = result["outcome"]
            if kind == "failed":
                counts["failed"] += 1
                self.stderr.write(f"{label}: failed; it will be tried again on the next run.")
            elif result["rolled_back"]:
                self._say(f"{label}: not kept; the email will be read again on the next run.")
            else:
                counts[kind] += 1
                self._say(f"{label}: {result['text']}")
