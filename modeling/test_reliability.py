"""Check the math in reliability.py on fake drives with known answers.

    python modeling/test_reliability.py

The checks:
  1. The AFR CI covers the true rate about 95% of the time.
  2. Piecewise-constant rates: ages on an interval edge land in the right interval; one interval
     gives plain F/E; known rates per age interval are recovered; the curve over time ends at the
     observed total and its range covers ~95%.
"""
import numpy as np
import pandas as pd

from reliability import afr_ci, interval_of, piecewise_curve, piecewise_rates

rng = np.random.default_rng(42)


PW_EDGES = [0, 1, 3, 5, np.inf]
PW_RATES = np.array([0.04, 0.015, 0.025, 0.06])  # a bathtub: high, low, rising, high


def piecewise_drives(n=40000):
    """Drives whose failure rate is PW_RATES[j] in age interval j. Each enters at age a and is
    followed up to 6 years. Failure age by inverse transform on the cumulative hazard."""
    a = rng.uniform(0, 4, size=n)
    end = a + rng.uniform(0.5, 6, size=n)
    lo, hi = np.array(PW_EDGES[:-1]), np.array(PW_EDGES[1:])
    cum = np.concatenate([[0], np.cumsum(PW_RATES[:-1] * (hi[:-1] - lo[:-1]))])  # H at each interval start
    interval = np.searchsorted(lo, a, "right") - 1
    H_a = cum[interval] + PW_RATES[interval] * (a - lo[interval])  # cumulative hazard at entry age a
    target = H_a + rng.exponential(size=n)            # alive at a, so add Exp(1) hazard
    j = np.searchsorted(cum, target, "right") - 1
    life = lo[j] + (target - cum[j]) / PW_RATES[j]
    return pd.DataFrame({"a": a, "t": np.minimum(life, end), "d": (life <= end).astype(int)})


def check(name, ok, detail):
    print(f"{'PASS' if ok else 'FAIL'}  {name}: {detail}")
    return ok


def main():
    results = []

    rate, exposure, trials = 0.015, 3000.0, 2000
    counts = rng.poisson(rate * exposure, size=trials)
    covered = np.mean([lo <= rate <= hi for _, lo, hi in (afr_ci(c, exposure) for c in counts)])
    results.append(check("AFR CI coverage", 0.93 <= covered <= 0.97, f"{covered:.1%} of {trials} (target 95%)"))

    results.append(check("age interval edges", list(interval_of([0.0, 0.5, 1.0, 1.01, 9.0])) == [-1, 0, 0, 1, 8],
                         "age exactly 1.0 counts in interval 0-1"))

    p = piecewise_drives()
    one = piecewise_rates(p.a, p.t, p.d, edges=[0, np.inf])
    results.append(check("one interval = plain F/E", np.isclose(one.rate[0], p.d.sum() / (p.t - p.a).sum()),
                         f"{one.rate[0]:.4f}"))
    est = piecewise_rates(p.a, p.t, p.d, edges=PW_EDGES)
    hit = ((est.rate_low <= PW_RATES) & (PW_RATES <= est.rate_high)).sum()
    results.append(check("piecewise rates recovered", hit >= len(PW_RATES) - 1,
                         f"{hit}/{len(PW_RATES)} true rates inside CI; est {np.round(est.rate.to_numpy(), 3)}"))

    first_day = rng.integers(0, 2000, size=len(p))
    end_day = first_day + (p.t - p.a).to_numpy() * 365.25
    q_start = np.arange(0, 2000 + 6 * 366, 91.0)
    curve = piecewise_curve(p.a, first_day, end_day, p.d, q_start, q_start + 91, edges=PW_EDGES)
    results.append(check("curve ends at total", np.isclose(curve["expected"][-1], p.d.sum()),
                         f"last expected {curve['expected'][-1]:.1f}, failures {p.d.sum()}"))
    per_q = np.diff(curve["expected"], prepend=0)
    sims = rng.poisson(per_q, size=(2000, per_q.size)).cumsum(axis=1)
    inside = ((sims >= curve["low"]) & (sims <= curve["high"]))[:, per_q.cumsum() > 5].mean()
    results.append(check("curve range coverage", 0.93 <= inside <= 0.99, f"{inside:.1%} of points inside (target ~95%)"))

    print(f"\n{sum(results)}/{len(results)} passed")
    raise SystemExit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
