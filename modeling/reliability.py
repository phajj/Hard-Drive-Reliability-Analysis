"""Shared reliability math. Each function is one formula in MODELS.md (M1 and M1b).

Ages are in years of power-on time (power-on hours / 8760).
"""
import numpy as np
import pandas as pd
from scipy.stats import chi2

HOURS_PER_YEAR = 8760


# M1 --------------------------------------------------------------------------
def afr_ci(failures: float, drive_years: float, level=0.95) -> tuple[float, float, float]:
    """AFR = F / E with the exact Poisson (Garwood) confidence interval."""
    alpha = 1 - level
    f, e = float(failures), float(drive_years)
    low = chi2.ppf(alpha / 2, 2 * f) / (2 * e) if f > 0 else 0.0
    high = chi2.ppf(1 - alpha / 2, 2 * f + 2) / (2 * e)
    return f / e, low, high


# M1b: piecewise-constant rate -------------------------------------------------------
# Drive age is split into intervals [b_0, b_1), [b_1, b_2), ... and the failure rate is
# constant inside each interval: r_j for interval j. One interval [0, inf) is the plain M1 model.
AGE_INTERVALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, np.inf]  # years
DAYS_PER_YEAR = 365.25


def interval_exposure(start, stop, edges=AGE_INTERVALS) -> np.ndarray:
    """Years spent in each age interval by drives aged `start` to `stop`.
    Works on arrays of any shape; adds a last axis with one entry per interval."""
    lo, hi = np.asarray(edges[:-1], float), np.asarray(edges[1:], float)
    start, stop = np.asarray(start, float)[..., None], np.asarray(stop, float)[..., None]
    return np.clip(np.minimum(stop, hi) - np.maximum(start, lo), 0, None)


def interval_of(age, edges=AGE_INTERVALS) -> np.ndarray:
    """Index of the age interval an age falls in (a failure at exactly b_j counts in interval j-1)."""
    return np.searchsorted(np.asarray(edges, float), np.asarray(age, float), side="left") - 1


def piecewise_rates(a, t, d, edges=AGE_INTERVALS, level=0.95) -> pd.DataFrame:
    """r_j = F_j / E_j per age interval, with the exact Poisson CI.
    a, t: age at entry and exit (years). d: 1 if the drive failed at age t."""
    E = interval_exposure(a, t, edges).sum(axis=0)
    F = np.bincount(interval_of(np.asarray(t)[np.asarray(d) == 1], edges), minlength=len(edges) - 1)
    rows = []
    for j, (f, e) in enumerate(zip(F, E)):
        rate, low, high = afr_ci(f, e, level) if e > 0 else (np.nan, np.nan, np.nan)
        rows.append({"age_from": edges[j], "age_to": edges[j + 1], "failures": int(f),
                     "drive_years": e, "rate": rate, "rate_low": low, "rate_high": high})
    return pd.DataFrame(rows)


def piecewise_curve(a0, first_day, end_day, failed, period_start, period_end,
                    edges=AGE_INTERVALS, level=0.95) -> dict:
    """The piecewise model drawn over calendar time.

    Drive i is a0[i] years old on day first_day[i] and ages one day per day until end_day[i]
    (the day after its last report). Periods (e.g. quarters) are [period_start, period_end)
    in the same day numbers. E[q, j] = drive-years spent in age interval j during period q.
    Expected failures by the end of period q: mu_q = sum over periods up to q and intervals j of
    r_j * E[q, j]. The range is the Poisson interval around mu_q (pointwise, rates taken as known).
    """
    from scipy.stats import poisson
    a0, first_day, end_day = (np.asarray(x, float) for x in (a0, first_day, end_day))
    s = np.maximum(first_day[:, None], np.asarray(period_start, float)[None, :])
    e = np.minimum(end_day[:, None], np.asarray(period_end, float)[None, :])
    e = np.maximum(e, s)                                   # no overlap -> zero length
    age = lambda day: a0[:, None] + (day - first_day[:, None]) / DAYS_PER_YEAR
    E = interval_exposure(age(s), age(e), edges).sum(axis=0)   # shape (periods, intervals)

    t = a0 + (end_day - first_day) / DAYS_PER_YEAR
    rates = piecewise_rates(a0, t, failed, edges, level)
    r = rates.rate.fillna(0).to_numpy()
    mu = np.cumsum(E @ r)
    alpha = 1 - level
    return {"rates": rates, "expected": mu,
            "low": poisson.ppf(alpha / 2, mu), "high": poisson.ppf(1 - alpha / 2, mu)}

