"""Shared reliability math. Each function is one formula in MODELS.md (M1-M6).

Ages are in years of power-on time (power-on hours / 8760).
Every drive is an interval: entry age a, exit age t, failed flag d (1 or 0).
Drives were usually already running when they first show up (a > 0), so every fit
uses a as a delayed entry (left truncation).
"""
import numpy as np
import pandas as pd
from numpy.typing import ArrayLike
from lifelines import KaplanMeierFitter
from lifelines.statistics import logrank_test
from scipy.optimize import minimize
from scipy.stats import chi2

HOURS_PER_YEAR = 8760


WRAP = 2 ** 16  # some Seagate models store power-on hours in 16 bits and roll over at 65,536


def unwrap_poh(first_poh, last_poh, first_date, last_date) -> pd.Series:
    """Fix a power-on-hours counter that rolled over. If adding 65,536 hours brings the
    last reading closer to first_poh + calendar hours, the counter wrapped, so add it."""
    cal_hours = (pd.to_datetime(last_date) - pd.to_datetime(first_date)).dt.days * 24
    expected = first_poh + cal_hours
    wrapped = (last_poh + WRAP - expected).abs() < (last_poh - expected).abs()
    return last_poh + WRAP * wrapped


def intervals(df: pd.DataFrame, entry="first_poh", exit="last_poh", event="failed",
              dates=("first_date", "last_date")) -> pd.DataFrame:
    """Turn power-on hours into (a, t, d) in years. Unwraps 16-bit rollover when the
    date columns are there. Drops drives with no time at risk (t <= a)."""
    last = df[exit]
    if dates and all(c in df for c in dates):
        last = unwrap_poh(df[entry], last, df[dates[0]], df[dates[1]])
    out = pd.DataFrame({
        "a": df[entry] / HOURS_PER_YEAR,
        "t": last / HOURS_PER_YEAR,
        "d": df[event].astype(int),
    }, index=df.index)
    return out[(out.t > out.a) & out.a.ge(0)]


# M1 --------------------------------------------------------------------------
def afr_ci(failures: float, drive_years: float, level=0.95) -> tuple[float, float, float]:
    """AFR = F / E with the exact Poisson (Garwood) confidence interval."""
    alpha = 1 - level
    f, e = float(failures), float(drive_years)
    low = chi2.ppf(alpha / 2, 2 * f) / (2 * e) if f > 0 else 0.0
    high = chi2.ppf(1 - alpha / 2, 2 * f + 2) / (2 * e)
    return f / e, low, high


# Piecewise-constant rate -------------------------------------------------------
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


def piecewise_fit(a0: ArrayLike, first_day: ArrayLike, end_day: ArrayLike, failed: ArrayLike,
                  edges: list[float] = AGE_INTERVALS, level: float = 0.95) -> pd.DataFrame:
    """Fit the piecewise rates to drives described by calendar days, as piecewise_curve does.

    Args:
        a0: Each drive's age in years on its first day.
        first_day: Each drive's first day, as a day number.
        end_day: The day after each drive's last report, as a day number.
        failed: 1 if the drive failed on its last report, else 0.
        edges: The age interval edges in years.
        level: The confidence level for each rate's range.

    Returns:
        One row per age interval, as piecewise_rates returns.
    """
    entry_ages = np.asarray(a0, float)
    first_days = np.asarray(first_day, float)
    end_days = np.asarray(end_day, float)
    exit_ages = entry_ages + (end_days - first_days) / DAYS_PER_YEAR
    return piecewise_rates(entry_ages, exit_ages, failed, edges, level)


def piecewise_curve(a0, first_day, end_day, failed, period_start, period_end,
                    edges=AGE_INTERVALS, level=0.95, rates: pd.DataFrame | None = None) -> dict:
    """The piecewise model drawn over calendar time.

    Drive i is a0[i] years old on day first_day[i] and ages one day per day until end_day[i]
    (the day after its last report). Periods (e.g. quarters) are [period_start, period_end)
    in the same day numbers. E[q, j] = drive-years spent in age interval j during period q.
    Expected failures by the end of period q: mu_q = sum over periods up to q and intervals j of
    r_j * E[q, j]. The range is the Poisson interval around mu_q (pointwise, rates taken as known).

    Args:
        a0: Each drive's age in years on its first day.
        first_day: Each drive's first day, as a day number.
        end_day: The day after each drive's last report, as a day number.
        failed: 1 if the drive failed on its last report, else 0.
        period_start: The first day of each period.
        period_end: The day after each period ends.
        edges: The age interval edges in years.
        level: The confidence level for the rates and the range.
        rates: Rates fitted to other drives (piecewise_fit), to test that fit on drives it
            never saw. When None, the rates are fitted to these same drives.

    Returns:
        "rates" (one row per age interval), "expected" (failures by the end of each period),
        and "low" and "high" (the range around it).
    """
    from scipy.stats import poisson
    a0, first_day, end_day = (np.asarray(x, float) for x in (a0, first_day, end_day))
    s = np.maximum(first_day[:, None], np.asarray(period_start, float)[None, :])
    e = np.minimum(end_day[:, None], np.asarray(period_end, float)[None, :])
    e = np.maximum(e, s)                                   # no overlap -> zero length
    age = lambda day: a0[:, None] + (day - first_day[:, None]) / DAYS_PER_YEAR
    E = interval_exposure(age(s), age(e), edges).sum(axis=0)   # shape (periods, intervals)

    if rates is None:
        rates = piecewise_fit(a0, first_day, end_day, failed, edges, level)
    r = rates.rate.fillna(0).to_numpy()
    mu = np.cumsum(E @ r)
    alpha = 1 - level
    return {"rates": rates, "expected": mu,
            "low": poisson.ppf(alpha / 2, mu), "high": poisson.ppf(1 - alpha / 2, mu)}


# M2 --------------------------------------------------------------------------
def rate_ratio(f1, e1, f0, e0, level=0.95) -> tuple[float, float, float]:
    """Rate ratio (group 1 vs reference group 0) with a log-scale normal CI."""
    z = _z(level)
    rr = (f1 / e1) / (f0 / e0)
    se = np.sqrt(1 / f1 + 1 / f0)
    return rr, rr * np.exp(-z * se), rr * np.exp(z * se)


# M3 --------------------------------------------------------------------------
def km(iv: pd.DataFrame, label=None, min_at_risk=100) -> pd.DataFrame:
    """Kaplan-Meier curve with delayed entry and Greenwood CI.
    Cut where fewer than min_at_risk drives are at risk."""
    f = KaplanMeierFitter(label=label).fit(iv.t, iv.d, entry=iv.a)
    curve = pd.concat([f.survival_function_, f.confidence_interval_], axis=1)
    curve.columns = ["S", "S_low", "S_high"]
    at_risk = f.event_table["at_risk"].reindex(curve.index)
    curve["at_risk"] = at_risk.values
    return curve[curve.at_risk >= min_at_risk].rename_axis("age_years").reset_index()


def logrank(iv1: pd.DataFrame, iv0: pd.DataFrame) -> float:
    """Log-rank test p-value between two groups, with delayed entry."""
    return logrank_test(iv1.t, iv0.t, iv1.d, iv0.d, entry_A=iv1.a, entry_B=iv0.a).p_value


# M4 --------------------------------------------------------------------------
def weibull_loglik(theta, a, t, d) -> float:
    """l(k, lam) = sum[ d*ln h(t) - (t/lam)^k + (a/lam)^k ], with theta = (ln lam, ln k).
    ln h(t) = ln k - ln lam + (k-1) ln(t/lam)."""
    log_lam, log_k = theta
    lam, k = np.exp(log_lam), np.exp(log_k)
    log_h = log_k - log_lam + (k - 1) * (np.log(t) - log_lam)
    return np.sum(d * log_h - (t / lam) ** k + (a / lam) ** k)


def fit_weibull(iv: pd.DataFrame) -> dict:
    """Weibull MLE with censoring and left truncation. S(t) = exp(-(t/lam)^k).
    Fitted on the log scale (ln lam, ln k) so both stay positive; 95% CIs from the
    inverse of the observed Fisher information (numerical Hessian)."""
    a, t, d = (iv[c].to_numpy(float) for c in ("a", "t", "d"))
    nll = lambda th: -weibull_loglik(th, a, t, d)
    # Start from the exponential fit (k = 1): lam = exposure / failures.
    start = np.array([np.log((t - a).sum() / max(d.sum(), 1)), 0.0])
    res = minimize(nll, start, method="Nelder-Mead", options={"xatol": 1e-8, "fatol": 1e-8, "maxiter": 5000})
    res = minimize(nll, res.x, method="BFGS")
    cov_log = np.linalg.inv(_hessian(nll, res.x))
    se = np.sqrt(np.diag(cov_log))
    lam, k = np.exp(res.x)
    z = _z(0.95)
    return {
        "k": k, "k_low": k * np.exp(-z * se[1]), "k_high": k * np.exp(z * se[1]),
        "lam": lam, "lam_low": lam * np.exp(-z * se[0]), "lam_high": lam * np.exp(z * se[0]),
        "median_life": weibull_quantile(0.5, k, lam),
        "b10_life": weibull_quantile(0.1, k, lam),
        "drives": len(iv), "failures": int(iv.d.sum()),
        "converged": bool(res.success),
        "cov_log": cov_log,  # covariance of (ln lam, ln k), used by the simulation
    }


def _hessian(f, x, eps=1e-4):
    """Central-difference Hessian of f at x."""
    n = len(x)
    H = np.zeros((n, n))
    for i in range(n):
        for j in range(n):
            ei, ej = np.eye(n)[i] * eps, np.eye(n)[j] * eps
            H[i, j] = (f(x + ei + ej) - f(x + ei - ej) - f(x - ei + ej) + f(x - ei - ej)) / (4 * eps ** 2)
    return H


def weibull_S(t, k, lam):
    return np.exp(-(np.asarray(t) / lam) ** k)


def weibull_quantile(p, k, lam):
    """Age by which a fraction p have failed: lam * (-ln(1-p))^(1/k)."""
    return lam * (-np.log(1 - p)) ** (1 / k)


# M5 --------------------------------------------------------------------------
def cond_fail_prob(a, h, k, lam):
    """P(fail before a+h | alive at a) = 1 - S(a+h)/S(a)."""
    a = np.asarray(a, dtype=float)
    return 1 - np.exp(-((a + h) / lam) ** k + (a / lam) ** k)


# M6 --------------------------------------------------------------------------
def draw_params(fit: dict, runs: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Draw (k, lam) per run from a normal on the log scale, using the MLE covariance."""
    mean = np.log([fit["lam"], fit["k"]])
    draws = np.exp(rng.multivariate_normal(mean, fit["cov_log"], size=runs))
    return draws[:, 1], draws[:, 0]  # k, lam


def simulate_failure_ages(a, k, lam, rng: np.random.Generator) -> np.ndarray:
    """Inverse transform: T = lam * ((a/lam)^k - ln U)^(1/k).
    a: ages now (n drives). k, lam: one value per run (shape runs).
    Returns the failure ages, shape (runs, n)."""
    a = np.asarray(a, dtype=float)[None, :]
    k = np.asarray(k, dtype=float)[:, None]
    lam = np.asarray(lam, dtype=float)[:, None]
    u = rng.random((k.shape[0], a.shape[1]))
    return lam * ((a / lam) ** k - np.log(u)) ** (1 / k)


def _z(level):
    from scipy.stats import norm
    return norm.ppf(1 - (1 - level) / 2)
