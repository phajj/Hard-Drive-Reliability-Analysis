"""Build the one-row-per-drive table from Backblaze's hosted Iceberg copy, no download needed.

Gives the same columns and rules as process_zips.py + build_drive_table.py (the zip
pipeline), so sample_by_rpm.py can read it in place of drives.parquet. It's written to its
own file so it never gets mixed up with a table built from the zips.

Needs the access keys in the repo's .env (see scripts/connect.py). Takes a few minutes.

Usage:
    python drive_table_from_iceberg.py [--out drives_from_iceberg.parquet]
"""
import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "scripts"))
from connect import connect  # noqa: E402

# Same columns and rules as summarize.py and build_drive_table.py.
QUERY = """
COPY (
  SELECT trim(serial_number)                                                    AS serial_number,
         -- older reports say 'Hitachi HDS...', later ones 'HGST HDS...': use one name per model
         regexp_replace(any_value(trim(model)), '^(HGST|Hitachi) ', '')          AS model,
         max(capacity_bytes)                                                    AS capacity_bytes,
         min(date)                                                              AS first_date,
         max(date)                                                              AS last_date,
         arg_min(smart_9_raw::DOUBLE, date) FILTER (WHERE smart_9_raw IS NOT NULL) AS first_poh,
         arg_max(smart_9_raw::DOUBLE, date) FILTER (WHERE smart_9_raw IS NOT NULL) AS last_poh,
         max(failure)                                                           AS failed,
         count(*)::DOUBLE                                                       AS days
  FROM drives
  WHERE serial_number IS NOT NULL AND trim(serial_number) <> '' AND date IS NOT NULL
  GROUP BY trim(serial_number)
  ORDER BY serial_number
) TO '{out}' (FORMAT parquet)
"""


def main() -> None:
    """Scan every daily report once and write one row per drive."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=Path("drives_from_iceberg.parquet"))
    args = parser.parse_args()

    absolute_out = args.out.resolve()
    out_path_text = absolute_out.as_posix()
    escaped_out_path = out_path_text.replace("'", "''")  # safe inside a SQL string
    connection = connect()
    print("Summarizing every drive in the Iceberg table (a few minutes)...")
    connection.execute(QUERY.format(out=escaped_out_path))

    summary_query = f"""
        SELECT count(*), sum(failed), count(DISTINCT model), min(first_date), max(last_date)
        FROM '{escaped_out_path}'
    """
    drive_count, failure_count, model_count, start_date, end_date = connection.execute(summary_query).fetchone()
    print(f"Wrote {args.out}")
    print(f"{drive_count:,} drives, {failure_count:,} failures, {model_count:,} models, {start_date} to {end_date}")


if __name__ == "__main__":
    main()
