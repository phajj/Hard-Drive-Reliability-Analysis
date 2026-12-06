"""Build a small website that shows the sample: failures over time and the failure rate per RPM class.

Reads the sample (default sample.parquet), counts failures per calendar quarter for each speed
class, computes each class's annualized failure rate, and writes one page plus its data file
(index.html -> index.data.js). The page also loads app.js and style.css, which must sit in the
same folder (../site/rpm/).

A drive's failure date is the last day it reported (Backblaze marks failure = 1 on that day).
AFR = failures / drive-years, where drive-years = days observed / 365.

Each class also gets the piecewise-constant rate model from MODELS.md (one failure rate per
drive-age interval): the expected cumulative failures per quarter and a 95% Poisson range, drawn as
a line and shaded range behind the dots, plus each interval's rate for the cards. The sample needs a
first_poh column (power-on hours at the first report).

--model-sample tests a model on drives it never saw: the rates are fitted to that sample instead
and then applied to --sample's drives, e.g. the main sample's model against drives first seen
from 2017 on.

Usage:
    python make_website.py [--sample sample.parquet] [--out ../site/rpm/index.html]
                           [--model-sample sample.parquet]
"""
import argparse
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "modeling"))
from reliability import HOURS_PER_YEAR, piecewise_curve, piecewise_fit  # noqa: E402

TEMPLATE = Path(__file__).with_name("website_template.html")

# The known-bad model. Pages whose sample has it get a toggle to refit without it
# (make_maker_pages.py), and modeling/refit_without_bad_model.py compares the two fits.
# Its rate is from data/samples/model_totals.csv (every drive, not just the sample).
BAD_MODEL = "ST31500541AS"
BAD_MODEL_NOTE = "fails about 10% a year"

# Notes shown next to a model in a card's model list, e.g. for a known-bad model.
# Rates are from data/samples/model_totals.csv (every drive, not just the sample).
MODEL_NOTES = {
    BAD_MODEL: "an old 1.5 TB Seagate (2013-2018) that failed roughly 10% a year",
}


def to_day(dates: pd.Series | pd.DatetimeIndex) -> np.ndarray:
    """Turn dates into day numbers counted from 1970-01-01.

    Args:
        dates: The dates to convert.

    Returns:
        The day number of each date.
    """
    return np.asarray(dates, dtype="datetime64[D]").astype(np.int64)


def time_at_risk(drives: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Describe each drive's time at risk the way the piecewise model reads it.

    A drive's age is its power-on hours at its first report plus the calendar time since.
    It is at risk from first_date to the day after last_date.

    Args:
        drives: Sample rows with first_poh, first_date, last_date and failed.

    Returns:
        Each drive's age in years on its first day, its first day and end day as day
        numbers, and its failed flag.
    """
    entry_ages = drives.first_poh.to_numpy() / HOURS_PER_YEAR
    first_days = to_day(pd.to_datetime(drives.first_date))
    end_days = to_day(pd.to_datetime(drives.last_date)) + 1
    failed_flags = drives.failed.to_numpy()
    return entry_ages, first_days, end_days, failed_flags


def build_data(s: pd.DataFrame, sample_name: str, by: str = "rpm_class", order: list | None = None,
               model_sample: pd.DataFrame | None = None, model_sample_name: str | None = None) -> dict:
    """Page data for a sample, or any subset of one.

    Args:
        s: The sample's drives.
        sample_name: The sample's file name, shown in the footer.
        by: The column whose values become the series (a card and a dot color each).
            The default is the RPM class, sorted by speed.
        order: The series in the order to show them. Needed when `by` isn't numeric.
        model_sample: When given, each series' rates are fitted to this sample's drives in
            the same series and only applied to `s`. That tests the model on drives it never
            saw. When None, the rates are fitted to `s` itself.
        model_sample_name: The model sample's file name, shown on the page. Required with
            model_sample.

    Returns:
        The page data that app.js reads.
    """
    if model_sample is not None and not model_sample_name:
        raise ValueError("model_sample_name is required with model_sample")
    s = s.copy()  # the date conversions below shouldn't leak into the caller's frame
    s["first_date"] = pd.to_datetime(s.first_date)
    s["last_date"] = pd.to_datetime(s.last_date)
    present = set(s[by].unique())
    classes = [c for c in order if c in present] if order else sorted(present, key=int)

    summary = []
    for cls in classes:
        g = s[s[by] == cls]
        drive_years = g.days.sum() / 365
        failures = int(g.failed.sum())
        models = sorted(g.model.unique().tolist())
        summary.append({
            "rpm": cls,  # the series key; app.js reads it as "rpm" whatever `by` is
            "drives": int(len(g)),
            "failures": failures,
            "drive_years": round(float(drive_years), 1),
            "afr": round(100 * failures / drive_years, 2),
            "models": models,
            "model_notes": {m: MODEL_NOTES[m] for m in models if m in MODEL_NOTES},
        })

    failed = s[s.failed == 1]
    quarter = failed.last_date.dt.to_period("Q")
    all_quarters = pd.period_range(s.first_date.min().to_period("Q"), s.last_date.max().to_period("Q"), freq="Q")
    counts = (failed.groupby([quarter, failed[by]]).size()
              .unstack(fill_value=0)
              .reindex(index=all_quarters, columns=classes, fill_value=0))

    # Piecewise-constant rate model (MODELS.md): one failure rate per drive-age interval, per class.
    # A drive's age = power-on hours at its first report + calendar time since. Day numbers
    # count from 1970-01-01; a drive is at risk from first_date to the day after last_date.
    q_start = to_day(all_quarters.start_time)
    q_end = to_day(all_quarters.end_time) + 1
    model = {}
    for cls in classes:
        g = s[s[by] == cls]
        fitted_rates = None
        if model_sample is not None:
            model_drives = model_sample[model_sample[by] == cls]
            if model_drives.empty:
                raise ValueError(f"The model sample has no drives in {by} = {cls}")
            fitted_rates = piecewise_fit(*time_at_risk(model_drives))
        entry_ages, first_days, end_days, failed_flags = time_at_risk(g)
        curve = piecewise_curve(entry_ages, first_days, end_days, failed_flags, q_start, q_end,
                                rates=fitted_rates)
        model[cls] = {
            "expected": [round(float(v), 1) for v in curve["expected"]],
            "low": [int(v) for v in curve["low"]],
            "high": [int(v) for v in curve["high"]],
            "intervals": [{"from": float(b.age_from), "to": None if np.isinf(b.age_to) else float(b.age_to),
                       "failures": int(b.failures), "drive_years": round(float(b.drive_years), 1),
                       "rate": None if np.isnan(b.rate) else round(100 * b.rate, 2),
                       "low": None if np.isnan(b.rate_low) else round(100 * b.rate_low, 2),
                       "high": None if np.isnan(b.rate_high) else round(100 * b.rate_high, 2)}
                      for b in curve["rates"].itertuples()],
        }

    page_data = {
        "quarters": [f"{p.year} Q{p.quarter}" for p in all_quarters],
        "series": {cls: [int(v) for v in counts[cls]] for cls in classes},
        "model": model,
        "summary": summary,
        "meta": {
            "sample_file": sample_name,
            "drives": int(len(s)),
            "failures": int(s.failed.sum()),
            "first_seen_min": str(s.first_date.min().date()),
            "first_seen_max": str(s.first_date.max().date()),
            "data_end": str(s.last_date.max().date()),
            "generated": str(date.today()),
        },
    }
    if model_sample is not None:
        page_data["model_fit_file"] = model_sample_name
        page_data["model_check_notes"] = model_check_notes(s, model_sample, by, classes)
    return page_data


def model_check_notes(s: pd.DataFrame, model_sample: pd.DataFrame, by: str, classes: list[str]) -> list[str]:
    """Warn about series where the test sample and the model's sample don't line up.

    Args:
        s: The test sample's drives.
        model_sample: The drives the model's rates were fitted to.
        by: The column the series come from.
        classes: The series in the test sample.

    Returns:
        One sentence per problem: a series with fewer drives than the largest one, or a series
        whose rates include BAD_MODEL when the test sample has none of its drives.
    """
    drive_counts = s[by].value_counts()
    largest_count = int(drive_counts.max())
    notes = []
    for cls in classes:
        class_drive_count = int(drive_counts[cls])
        class_models = set(s[s[by] == cls].model)
        if class_drive_count < largest_count:
            model_word = "model" if len(class_models) == 1 else "models"
            notes.append(f"{cls}: only {class_drive_count:,} drives ({len(class_models)} {model_word}) "
                         f"were first seen in this period, so it has fewer drives than the others.")
        model_sample_models = set(model_sample[model_sample[by] == cls].model)
        is_bad_model_only_in_fit = BAD_MODEL in model_sample_models and BAD_MODEL not in class_models
        if is_bad_model_only_in_fit:
            notes.append(f"{cls}: the model's rates include {BAD_MODEL} ({BAD_MODEL_NOTE}), "
                         f"which has no drives in this sample.")
    return notes


def quarters_outside_range(page_data: dict, series_key: str) -> int:
    """Count the quarters where the real cumulative failures fall outside the model's 95% range.

    Args:
        page_data: The output of build_data().
        series_key: The series to check, e.g. "7200".

    Returns:
        How many quarters fall below the range or above it.
    """
    model_curve = page_data["model"][series_key]
    running_total = 0
    outside_count = 0
    for quarter_index, quarter_failures in enumerate(page_data["series"][series_key]):
        running_total += quarter_failures
        is_below = running_total < model_curve["low"][quarter_index]
        is_above = running_total > model_curve["high"][quarter_index]
        if is_below or is_above:
            outside_count += 1
    return outside_count


def write_page(data: dict, out: Path, template: str) -> Path:
    """Write the page and its data file (out.html -> out.data.js). Returns the data file's path.

    The data goes in a .js file (not .json) so the page still works when opened straight from disk.
    """
    data_file = out.with_suffix(".data.js")
    out.parent.mkdir(parents=True, exist_ok=True)
    data_file.write_text(f"window.DATA = {json.dumps(data)};\n", encoding="utf-8")
    out.write_text(template.replace("__DATA_FILE__", data_file.name), encoding="utf-8")
    return data_file


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sample", type=Path, default=Path("sample.parquet"))
    ap.add_argument("--out", type=Path, default=Path("../site/rpm/index.html"))
    ap.add_argument("--model-sample", type=Path, default=None,
                    help="fit the model's rates to this sample and apply them to --sample")
    args = ap.parse_args()

    model_sample = None
    model_sample_name = None
    if args.model_sample is not None:
        model_sample = pd.read_parquet(args.model_sample)
        model_sample_name = args.model_sample.name
    data = build_data(pd.read_parquet(args.sample), args.sample.name,
                      model_sample=model_sample, model_sample_name=model_sample_name)
    data_file = write_page(data, args.out, TEMPLATE.read_text(encoding="utf-8"))
    m = data["meta"]
    print(f"Wrote {args.out} and {data_file.name} from {args.sample}: {m['drives']:,} drives, {m['failures']:,} failures, "
          f"{len(data['quarters'])} quarters")
    if model_sample is not None:
        print(f"Model rates fitted to {model_sample_name}. Quarters outside its 95% range:")
    else:
        print("Quarters outside the model's 95% range:")
    for series_key in data["series"]:
        outside_count = quarters_outside_range(data, series_key)
        print(f"  {series_key}: {outside_count} of {len(data['quarters'])}")


if __name__ == "__main__":
    main()
