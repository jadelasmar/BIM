"""Imports one quotation email: shared by the IMAP command, the saved-file
rehearsal and the drag-and-drop upload, so they behave the same way."""

import logging

from django.conf import settings
from django.db import IntegrityError, transaction

from .pdf_text import PdfTextError, extract_pdf_text
from .services import OUTCOME_CREATED, OUTCOME_IGNORED, OUTCOME_NOTHING, import_quotation

logger = logging.getLogger("apps.quotes.import")


def _import_one(mail, label, filename, data):
    """Imports one PDF; returns (outcome, text, quotation or None)."""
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
        return "failed", "", None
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
        return "skipped", "already imported.", None
    except Exception:
        logger.exception("Quotation import failed for %s", label)
        return "failed", "", None
    if outcome == OUTCOME_CREATED:
        return "created", f"created {quotation.client_request.request_number}.", quotation
    if outcome == OUTCOME_NOTHING:
        return "no_hardware", "nothing to order (software or services only).", quotation
    if outcome == OUTCOME_IGNORED:
        return "ignored", "not a quotation or invoice.", None
    if quotation is not None:
        return "pending", f"waiting for review ({quotation.problem}).", quotation
    return "skipped", f"already imported ({outcome.replace('_', ' ')}).", None


def import_email(mail):
    """Imports every PDF of one email; returns a result per PDF:
    {attachment, outcome, text, quotation_id, request_number}.

    The PDFs are kept all together or not at all: the next run skips an email
    it already knows, so if one PDF fails the others are rolled back and the
    whole email is read again next time (their outcome is still reported, with
    `rolled_back` true on every result)."""
    results = []
    with transaction.atomic():
        for filename, data in mail.attachments:
            label = f"{mail.message_id} {filename}"
            outcome, text, quotation = _import_one(mail, label, filename, data)
            request_number = None
            if quotation is not None and quotation.client_request_id:
                request_number = quotation.client_request.request_number
            results.append(
                {
                    "attachment": filename,
                    "outcome": outcome,
                    "text": text,
                    "quotation_id": quotation.pk if quotation is not None else None,
                    "request_number": request_number,
                    "rolled_back": False,
                }
            )
        if any(result["outcome"] == "failed" for result in results):
            transaction.set_rollback(True)
            for result in results:
                result["rolled_back"] = True
                if result["outcome"] != "failed":
                    result["quotation_id"] = None
                    result["request_number"] = None
    return results
