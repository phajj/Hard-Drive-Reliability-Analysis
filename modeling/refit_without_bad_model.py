"""Refit M1b (MODELS.md) without the bad Seagate model ST31500541AS and compare the fit.

    python modeling/refit_without_bad_model.py

ST31500541AS is an old 1.5 TB Seagate that failed about 10% a year, four times the rest
of the 5900 RPM class. This script:
  1. writes a copy of each RPM sample without it, next to the original
     (rpm_analysis/sample_no_bad_model.parquet, sample_all_eras_no_bad_model.parquet).
     The originals are not changed.
  2. refits M1b (same age intervals, same math) per RPM class, on the original and the copy.
  3. counts the quarters where the real total falls outside the model's 95% range.

Writes to data/models/:
  m1b_refit_rates.csv  each age interval's rate + 95% CI, before and after
  m1b_refit_fit.csv    quarters outside the 95% range, before and after
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "rpm_analysis"))
from make_website import BAD_MODEL, build_data  # noqa: E402  (same fit the site's charts use)

SAMPLES = {
    "main": REPO_ROOT / "rpm_analysis" / "sample.parquet",
    "all_eras": REPO_ROOT / "rpm_analysis" / "sample_all_eras.parquet",
}
MODELS_OUTPUT_DIR = REPO_ROOT / "data" / "models"


def copy_without_bad_model(sample: pd.DataFrame, sample_path: Path) -> pd.DataFrame:
    """Write a copy of a sample with the bad model removed, and return the copy.

    Args:
        sample: The original sample's drives.
        sample_path: The original sample's parquet file. The copy goes next to it, and the
            original is left as it is.

    Returns:
        The sample without the bad model's drives.
    """
    is_good_model = sample.model != BAD_MODEL
    cleaned_sample = sample.loc[is_good_model]
    copy_path = sample_path.with_name(f"{sample_path.stem}_no_bad_model.parquet")
    cleaned_sample.to_parquet(copy_path, index=False)
    removed_count = len(sample) - len(cleaned_sample)
    copy_path_in_repo = copy_path.relative_to(REPO_ROOT)
    print(f"wrote {copy_path_in_repo}: {len(cleaned_sample):,} drives "
          f"({removed_count} {BAD_MODEL} drives removed)")
    return cleaned_sample


def quarters_outside_range(page_data: dict, rpm_class: str) -> list[str]:
    """List the quarters where the real cumulative failures fall outside the model's range.

    Args:
        page_data: The output of build_data() for a sample.
        rpm_class: The class to check, e.g. "5900".

    Returns:
        The quarters (e.g. "2015 Q3") where the real total is below the low end or above
        the high end of the 95% range.
    """
    cumulative_failures = np.cumsum(page_data["series"][rpm_class])
    class_model = page_data["model"][rpm_class]
    outside_quarters = []
    for index, quarter in enumerate(page_data["quarters"]):
        real_total = cumulative_failures[index]
        is_below = real_total < class_model["low"][index]
        is_above = real_total > class_model["high"][index]
        if is_below or is_above:
            outside_quarters.append(quarter)
    return outside_quarters


def fit_rows(sample_name: str, version: str, sample: pd.DataFrame) -> tuple[list[dict], list[dict]]:
    """Fit M1b per RPM class and collect its rates and fit check.

    Args:
        sample_name: Which sample this is ("main" or "all_eras").
        version: "original" or "without_bad_model".
        sample: The drives to fit.

    Returns:
        Two lists of table rows: the rate of every age interval per class, and the fit
        check (quarters outside the 95% range) per class.
    """
    page_data = build_data(sample, sample_name)
    rate_rows = []
    fit_check_rows = []
    for class_summary in page_data["summary"]:
        rpm_class = class_summary["rpm"]
        for age_interval in page_data["model"][rpm_class]["intervals"]:
            rate_rows.append({
                "sample": sample_name, "version": version, "rpm_class": rpm_class,
                "age_from": age_interval["from"], "age_to": age_interval["to"],
                "failures": age_interval["failures"], "drive_years": age_interval["drive_years"],
                "rate_pct": age_interval["rate"], "rate_low_pct": age_interval["low"],
                "rate_high_pct": age_interval["high"],
            })
        outside_quarters = quarters_outside_range(page_data, rpm_class)
        fit_check_rows.append({
            "sample": sample_name, "version": version, "rpm_class": rpm_class,
            "drives": class_summary["drives"], "failures": class_summary["failures"],
            "afr_pct": class_summary["afr"],
            "quarters": len(page_data["quarters"]),
            "quarters_outside": len(outside_quarters),
            "outside_list": " ".join(outside_quarters),
        })
    return rate_rows, fit_check_rows


def main() -> None:
    """Write the cleaned copies, refit M1b on both versions and save the comparison."""
    MODELS_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    all_rate_rows = []
    all_fit_check_rows = []
    for sample_name, sample_path in SAMPLES.items():
        original_sample = pd.read_parquet(sample_path)
        cleaned_sample = copy_without_bad_model(original_sample, sample_path)
        versions = {"original": original_sample, "without_bad_model": cleaned_sample}
        for version, sample in versions.items():
            rate_rows, fit_check_rows = fit_rows(sample_name, version, sample)
            all_rate_rows.extend(rate_rows)
            all_fit_check_rows.extend(fit_check_rows)

    rates_table = pd.DataFrame(all_rate_rows)
    fit_table = pd.DataFrame(all_fit_check_rows)
    rates_table.to_csv(MODELS_OUTPUT_DIR / "m1b_refit_rates.csv", index=False)
    fit_table.to_csv(MODELS_OUTPUT_DIR / "m1b_refit_fit.csv", index=False)

    print()
    fit_columns = ["sample", "rpm_class", "version", "drives", "failures", "afr_pct", "quarters_outside"]
    fit_summary = fit_table[fit_columns]
    fit_summary_text = fit_summary.to_string(index=False)
    print(fit_summary_text)
    print()
    rates_5900 = rates_table[rates_table.rpm_class == "5900"]
    rate_by_age = rates_5900.pivot_table(index=["sample", "age_from"], columns="version", values="rate_pct")
    print("5900 RPM rate by age (% per year):")
    print(rate_by_age.to_string())
    output_dir_in_repo = MODELS_OUTPUT_DIR.relative_to(REPO_ROOT)
    print(f"\nwrote {output_dir_in_repo}/m1b_refit_rates.csv and m1b_refit_fit.csv")


if __name__ == "__main__":
    main()
