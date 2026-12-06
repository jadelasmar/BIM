import sys
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.stock.models import Client
from apps.stock.tasklogger_import import build_review, flag_counts, read_rows, write_review_files


class Command(BaseCommand):
    help = (
        "Write review-open-companies.csv and review-existing-clients.csv next to a Tasklogger"
        " export, for editing by hand before import_tasklogger_clients. Writes nothing to the database."
    )

    def add_arguments(self, parser):
        parser.add_argument("csv_path", help="The Tasklogger export with open and closed companies.")
        parser.add_argument("--out", help="Folder for the two files (default: next to csv_path).")
        parser.add_argument("--force", action="store_true", help="Replace review files that already exist.")

    def handle(self, *args, **options):
        try:
            rows = read_rows(options["csv_path"])
            review, existing_review, repeats = build_review(rows, list(Client.objects.order_by("name")))
            paths = write_review_files(
                options["out"] or Path(options["csv_path"]).parent, review, existing_review, overwrite=options["force"]
            )
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            raise CommandError(str(exc)) from exc

        lines = [f"Open rows for review: {len(review)}", f"Existing BIM clients: {len(existing_review)}"]
        lines += [f"  {flag}: {count}" for flag, count in flag_counts(review)]
        lines.append(f"  flagged rows (any flag): {sum(1 for row in review if row['flags'])}")
        lines.append(f"Rows repeating an earlier Client ID, left out: {len(repeats)}")
        lines += [f"  [{row['client_id']}] {row['company']} | {row['business_name']}" for row in repeats]
        lines += [f"Written: {path}" for path in paths]
        encoding = getattr(sys.stdout, "encoding", None) or "utf-8"
        for line in lines:
            self.stdout.write(line.encode(encoding, "replace").decode(encoding))
