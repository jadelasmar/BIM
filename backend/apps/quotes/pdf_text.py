"""Text of a quotation PDF, read in memory. The PDF and its bytes are never
saved anywhere."""

import io
import logging

from pypdf import PdfReader
from pypdf.errors import PyPdfError

# pypdf logs every odd construct it meets; one bad PDF should not flood the log.
logging.getLogger("pypdf").setLevel(logging.ERROR)

MAX_PAGES = 20


class PdfTextError(Exception):
    """The PDF could not be read (damaged, encrypted, not a PDF)."""


def extract_pdf_text(data):
    """All pages' text, in layout mode (keeps table columns apart) with the plain
    mode as a fallback for pages layout mode cannot read."""
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise PdfTextError("The PDF is password protected.")
        pages = []
        for page in reader.pages[:MAX_PAGES]:
            try:
                text = page.extract_text(extraction_mode="layout")
            except Exception:  # layout mode is experimental in pypdf
                text = ""
            if not text.strip():
                text = page.extract_text() or ""
            pages.append(text)
    except PdfTextError:
        raise
    except (PyPdfError, ValueError, KeyError, TypeError, OSError) as exc:
        raise PdfTextError(f"The PDF could not be read ({exc.__class__.__name__}).") from exc
    return "\n".join(pages)
