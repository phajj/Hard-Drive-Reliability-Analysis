# Models

The math behind the site's charts. The code is in `modeling/reliability.py`.

| Model | What it gives | On the site |
|---|---|---|
| M1 | One failure rate per group | Failure-rate cards |
| M1b | A failure rate for each age interval | Model line and 95% range on the cumulative failure charts, and the model check page (drives since 2017) |

Survival models and simulation are [future work](./ANALYSIS_PLAN.md#future-work).

- **Drive-year:** one drive running for one year.
- **Failure rate:** failures per drive-year, written as a percent (AFR, annualized failure rate).

## M1. Constant failure rate

Code: `afr_ci()`

### Idea
Every drive-year has the same small chance $r$ of a failure. It doesn't matter how old the drive is.

### Variables
- $n$ = number of drives
- $E$ = total drive-years for all $n$ drives
- $F$ = total failures
- $r$ = failure rate (failures per drive-year)

### Model
Failures are Poisson:

$\displaystyle F \sim \text{Poisson}(rE)$

### Estimate (maximum likelihood)

$\displaystyle \ell(r) = -rE + F \ln(rE)$

$\displaystyle \frac{d\ell}{dr} = -E + \frac{F}{r} = 0 \quad\Rightarrow\quad \hat r = \frac{F}{E}$

### 95% confidence interval

$\displaystyle \left[\frac{\chi^2_{0.025}(2F)}{2E},\ \frac{\chi^2_{0.975}(2F + 2)}{2E}\right]$

### Example (5900 RPM)
$F = 788$, $E \approx 29{,}300$ drive-years

$\displaystyle \hat r = \frac{788}{29{,}300} \approx 2.69\% \text{ per year}, \qquad \text{95\% CI } (2.50\%,\ 2.88\%)$

## Why we switched to M1b

M1 says the rate never changes with age. When we drew M1 on the failure charts, the real totals fell outside its 95% range in 18–20 of 54 quarters for every RPM class. Drives don't fail at one steady rate. They follow a "bathtub": more failures when new, fewer in the middle years, more again as they wear out.

M1b keeps M1's math but gives each age interval its own rate. This makes the model more precise without making it harder: each interval is just M1 on its own.

## M1b. Piecewise-constant failure rate (rate by drive age)

Code: `piecewise_rates()` and `piecewise_curve()`. This is the model on the site's charts.

### Variables
- $n$ = number of drives
- $a_i$ = age of drive $i$ when first seen (years)
- $t_i$ = age of drive $i$ when last seen (years)
- $\delta_i$ = 1 if drive $i$ failed, 0 if not
- $b_0, b_1, \dots, b_J$ = age interval edges $(0, 1, 2, \dots, 8, \infty)$
- $r_j$ = failure rate in age interval $j$ (failures per drive-year)
- $E_j$ = drive-years spent in interval $j$
- $F_j$ = failures in interval $j$

A drive's age is its power-on hours at the first report ÷ 8,760, plus the time since.

### Model
The failure rate is constant within each age interval:

$\displaystyle r(x) = r_j \quad \text{for } b_{j-1} < x \le b_j$

### Exposure in each interval

$\displaystyle E_j = \sum_{i=1}^{n} \max\big(0,\ \min(t_i, b_j) - \max(a_i, b_{j-1})\big)$

### Failures in each interval are Poisson

$\displaystyle F_j \sim \text{Poisson}(r_j E_j)$

### Estimate (maximum likelihood)

$\displaystyle \ell(r_j) = -r_j E_j + F_j \ln(r_j E_j)$

$\displaystyle \frac{d\ell}{dr_j} = -E_j + \frac{F_j}{r_j} = 0 \quad\Rightarrow\quad \hat r_j = \frac{F_j}{E_j}$

### 95% confidence interval

$\displaystyle \left[\frac{\chi^2_{0.025}(2F_j)}{2E_j},\ \frac{\chi^2_{0.975}(2F_j + 2)}{2E_j}\right]$

### Example (7200 RPM, age 2–3 years)
$F = 40$, $E = 4{,}580$ drive-years

$\displaystyle \hat r = \frac{40}{4{,}580} \approx 0.87\% \text{ per year}, \qquad \text{95\% CI } (0.62\%,\ 1.19\%)$

With one interval ($b_0 = 0$, $b_1 = \infty$), M1b is exactly M1.

### The chart line
The expected total failures by quarter $q$ add up each interval's rate × the drive-years spent in that interval so far ($E_{jp}$ = drive-years in interval $j$ during quarter $p$):

$\displaystyle \mu_q = \sum_{p=1}^{q} \sum_{j=1}^{J} \hat r_j \, E_{jp}$

The shaded range is the 95% range of $\text{Poisson}(\mu_q)$.

### Results (main sample)
Quarters where the real total falls outside the 95% range, out of 54:

| Class | M1 | M1b |
|---|---|---|
| 5700 RPM | 19 | 7 |
| 5900 RPM | 18 | 25 |
| 7200 RPM | 20 | 6 |

- **7200 RPM** is a bathtub: 1.54% in year 1, 0.87% at 2–3 years, 2.43% at 6–7 years.
- **5700 RPM** is low at every age (0.2%–0.6%).
- **5900 RPM** fits worse. Its failures piled up in 2015–2017 at every age, so the cause is tied to *when*, not *how old*. An age model can't capture that.

### Refit without the bad Seagate model
5900 RPM has two Seagate models. `ST31500541AS` (1.5 TB, 2013–2018) failed about 10% a year across every drive Backblaze ran (about 11% in our samples); `ST4000DM000` failed about 2.6%. We removed `ST31500541AS` and refit M1b the same way (same age intervals, same math).

Code: `modeling/refit_without_bad_model.py`. The copies without it are `rpm_analysis/sample_no_bad_model.parquet` and `sample_all_eras_no_bad_model.parquet`. Results are in `data/models/m1b_refit_*.csv`.

5900 RPM quarters outside the 95% range, out of 54:

| Sample | With it | Without it |
|---|---|---|
| Main (era-matched) | 25 | 0 |
| All eras | 24 | 16 |

- 282 drives and 54 failures come out. 5900 RPM's AFR drops from 2.74% to 2.59% (main sample).
- The rates that move are at ages 3–6, where the bad model's failures were: 4–5 years goes from 2.52% to 2.03% (main sample). The other intervals barely change.
- **Main sample:** the bad model was the whole problem. Without it, M1b fits every quarter.
- **All eras:** the fit improves but 16 quarters are still too high, all in 2014–2018. In both samples, `ST4000DM000` drives first seen in 2013–2014 failed more than those from 2015–2016. The 2015–2016 drives failed about 2.0–2.5% a year. The gap is bigger in the all-eras sample: its 2013 drives failed 4.5% a year, against 3.75% in the main sample. That is a when-it-was-installed effect, which an age-only model can't capture.
- 5700 and 7200 RPM don't change: the bad model is only in 5900.

### Model check: drives since 2017
Every fit above is checked on the same drives it was fitted to. To test it on drives it never saw, we fit the rates $\hat r_j$ to the main sample (drives first seen 2013–2016) and apply them, unchanged, to a new sample of drives first seen from 2017 on. Only $E_{jp}$ comes from the new drives.

Code: `piecewise_fit()` fits the rates, and `piecewise_curve(..., rates=...)` applies them. The new sample is `rpm_analysis/sample_2017_on.parquet`, and the page is `site/rpm/since_2017.html`.

| Class | Drives | Failures | Expected | Quarters outside the 95% range (of 39) |
|---|---|---|---|---|
| 5700 RPM | 5,000 | 183 | 139 | 16, all above |
| 5900 RPM | 485 | 60 | 34 | 39, all above |
| 7200 RPM | 5,000 | 281 | 232 | 16, all above |

- Every class failed more than the older drives' rates predict: about 30% more for 5700, 20% more for 7200 and 80% more for 5900.
- 5900 has only 485 drives, all `ST4000DM000`, so it's the weakest check. Its rates also include `ST31500541AS`, which has no drives after 2016.
- So an age-only model fitted to one era doesn't carry over to drives installed later.

### Assumptions
- The rate depends only on age.
- Drives fail independently.
- Drives run 24/7, so age goes up one day per calendar day.
