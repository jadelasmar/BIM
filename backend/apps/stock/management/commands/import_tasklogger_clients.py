import sys
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.stock.tasklogger_import import (
    CLOSED_NAMES_FILE,
    EXCLUDED_FILE,
    EXISTING_REVIEW_FILE,
    OPEN_REVIEW_FILE,
    TOTALS_END,
    apply_plan,
    format_report,
    plan_import,
    read_closed_names,
    read_excluded,
    read_existing_review,
    read_open_review,
    read_rows,
    write_groups_report,
)


class Command(BaseCommand):
    help = (
        "Import clients from a Tasklogger company export, using the reviewed files made by"
        " make_tasklogger_review. Dry run unless --apply is given."
    )

    def add_arguments(self, parser):
        parser.add_argument("csv_path", help="The Tasklogger export with open and closed companies.")
        parser.add_argument("--open-review", help=f"Default: {OPEN_REVIEW_FILE} next to csv_path.")
        parser.add_argument("--existing-review", help=f"Default: {EXISTING_REVIEW_FILE} next to csv_path.")
        parser.add_argument("--excluded", help=f"Rows left out (client_id, reason). Default: {EXCLUDED_FILE} next to csv_path, if it exists.")
        parser.add_argument("--closed-names", help=f"Names for closed rows of reviewed brands. Default: {CLOSED_NAMES_FILE} next to csv_path, if it exists.")
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--dry-run", action="store_true", help="Report only (the default).")
        mode.add_argument("--apply", action="store_true", help="Write the changes.")
        parser.add_argument("--groups-report", help="Also write every Group with 2+ clients (group, count, names, Client IDs, companies) to this CSV; report only.")
        parser.add_argument("--report", help="Write the full report to this file (UTF-8); print the totals only.")

    def handle(self, *args, **options):
        folder = Path(options["csv_path"]).parent
        try:
            rows = read_rows(options["csv_path"])
            open_review = read_open_review(options["open_review"] or folder / OPEN_REVIEW_FILE)
            existing_review = read_existing_review(options["existing_review"] or folder / EXISTING_REVIEW_FILE)
            excluded_path = Path(options["excluded"] or folder / EXCLUDED_FILE)
            excluded = read_excluded(excluded_path) if options["excluded"] or excluded_path.exists() else []
            names_path = Path(options["closed_names"] or folder / CLOSED_NAMES_FILE)
            closed_names = read_closed_names(names_path) if options["closed_names"] or names_path.exists() else []
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            raise CommandError(str(exc)) from exc

        plan = plan_import(rows, open_review, existing_review, excluded, closed_names)
        if plan["problems"]:
            lines = [f"Refusing to run: {len(plan['problems'])} problems in the review files. Nothing was written."]
            lines += [f"  {text}" for text in plan["problems"]]
            self._print(lines)
            raise CommandError("Fix the review files and run again.")
        if options["apply"]:
            apply_plan(plan)
        lines = format_report(plan, applied=options["apply"])
        if options["groups_report"]:
            try:
                write_groups_report(options["groups_report"], plan)
            except OSError as exc:
                raise CommandError(str(exc)) from exc

        if options["report"]:
            with open(options["report"], "w", encoding="utf-8") as handle:
                handle.write("\n".join(lines) + "\n")
            # The totals and marker counts, up to the first list.
            lines = lines[: lines.index(TOTALS_END)]
            lines.append(f"Full report: {options['report']}")
        self._print(lines)

    def _print(self, lines):
        # A Windows pipe may not be able to print every name; never fail on one.
        encoding = getattr(sys.stdout, "encoding", None) or "utf-8"
        for line in lines:
            self.stdout.write(line.encode(encoding, "replace").decode(encoding))
