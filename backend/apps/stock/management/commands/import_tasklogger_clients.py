import sys

from django.core.management.base import BaseCommand, CommandError

from apps.stock.tasklogger_import import (
    MATCH_LIST_TITLE,
    apply_plan,
    format_report,
    plan_import,
    read_rows,
)


class Command(BaseCommand):
    help = "Import clients from a Tasklogger company export. Dry run unless --apply is given."

    def add_arguments(self, parser):
        parser.add_argument("csv_path")
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument("--dry-run", action="store_true", help="Report only (the default).")
        mode.add_argument("--apply", action="store_true", help="Write the changes.")
        parser.add_argument("--report", help="Write the full report to this file (UTF-8); print the totals only.")

    def handle(self, *args, **options):
        try:
            rows = read_rows(options["csv_path"])
        except (OSError, UnicodeDecodeError, ValueError) as exc:
            raise CommandError(str(exc)) from exc

        plan = plan_import(rows)
        if options["apply"]:
            apply_plan(plan)
        lines = format_report(plan, rows, applied=options["apply"])

        if options["report"]:
            with open(options["report"], "w", encoding="utf-8") as handle:
                handle.write("\n".join(lines) + "\n")
            # The totals and marker counts, up to the first list.
            lines = lines[: lines.index(MATCH_LIST_TITLE)]
            lines.append(f"Full report: {options['report']}")
        # A Windows pipe may not be able to print every name; never fail on one.
        encoding = getattr(sys.stdout, "encoding", None) or "utf-8"
        for line in lines:
            self.stdout.write(line.encode(encoding, "replace").decode(encoding))
