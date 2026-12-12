# Analysis

## What we compared
1. **Spin speed (RPM) vs failure rate:** 5700 vs 5900 vs 7200 RPM. See [RPM_ANALYSIS.md](./rpm_analysis/RPM_ANALYSIS.md) for the data and [MODELS.md](./MODELS.md) for the math.
   - Failure rate per class (M1) and cumulative failures per quarter
   - Failure rate by drive age (M1b)
   - Era-matched and all-era samples, and a refit without the bad Seagate model `ST31500541AS`
   - Model check: the main sample's rates tested on drives first seen from 2017 on (`site/rpm/since_2017.html`). Newer drives failed more than predicted in every class.
2. **Spin speed within each maker:** the same charts for Seagate, WD and Toshiba on their own (`site/manufacturers/`). The WD page compares 5700 (all HGST) with 7200, and the Seagate page compares 5900 with 7200.
3. **Seagate vs Western Digital vs Toshiba:** failure rate and cumulative failures per maker, from `maker_random_2000.csv` (`site/manufacturers/compare.html`).

## Samples
In `data/samples/`, built by `scripts/build_samples.py` with a fixed seed. The spin speed samples are in `rpm_analysis/` (see RPM_ANALYSIS.md).

| File | What's in it | Used for |
|---|---|---|
| `maker_random_2000.csv` | 2000 data HDDs from each maker, failed or not | Comparing makers |
| `model_totals.csv` | Every model: drives, failures, drive-days and drive-hours | The failure rate quoted for `ST31500541AS` on the site |

### Same number of drives per maker
A plain random sample follows Backblaze's fleet: about 63% Seagate, 21% WD and 15% Toshiba among failed drives. That makes Toshiba the noisiest group. So `maker_random_2000.csv` takes 2000 drives from each maker. This is **stratified sampling with equal allocation**. Within each maker the pick is random, so each maker's model mix matches the real data.

- Each maker's failure rate comes from its own 2000 drives.
- Don't pool the three makers into one "all drives" number. If you need one, weight each maker by its share of drives.
- 2000 is set by `N_PER_MAKER` in `build_samples.py`.

### Columns
- `serial_number`, `model`, `drive_type`, `role`, `manufacturer`, `capacity_bytes`, `datacenter`
- `first_date`, `last_date`: first and last day the drive shows up (for failed drives, the day it failed)
- `days_observed`: number of daily reports
- `failed`: 1 if it failed, 0 if it was still running or was removed for another reason
- `poh_first`, `poh_last`: power-on hours at the first and last report. `poh_last` is drive life.
- `poh_ratio`: power-on hours gained / calendar hours over the same stretch. Should be close to 1.
- `poh_suspect`: true if power-on hours look wrong (ratio far from 1, zero, or over 15 years)

## Future work

### Model vs model, per maker
Power-on hours at failure by model and capacity, and failures per drive-year by model, run for Seagate, WD and Toshiba separately.
- Removed: `scripts/split_by_maker.py`, and the `failed_1000.csv` and `hdd_random_1000.csv` samples (picks in the old `scripts/build_samples.py`).
- `model_totals.csv` already has drives, failures and drive-days per model.
- For reference, HDD drive-days by maker: Seagate 48%, WD 30% (12% WDC, 16% HGST, 2% Hitachi), Toshiba 21%.

### More maker comparisons
- Power-on hours at failure per maker. Removed: `maker_failed_2000.csv`, 2000 failed data HDDs per maker.
- Survival curves per maker instead of plain rates.
- Drives of similar age and capacity, so a maker gap isn't really an era gap.

### Survival models
Rate ratios between groups, Kaplan-Meier curves with log-rank tests, and Weibull fits (shape and B10 life).
- Removed: `modeling/rpm_models.py`, its results (`data/models/rpm_*.csv`), and the matching functions and tests in `modeling/reliability.py` and `test_reliability.py`.
- That first pass found that 7200 RPM fails 3.4× as often as 5700 within HGST but 0.62× as often as 5900 within Seagate. It was never checked, so don't quote it as a result.
- Things to fix first: some Weibull fits didn't report convergence, and median lives came out far past the oldest drive (14.5 years).
- The removed `intervals()` also fixed a power-on-hours counter that rolls over at 65,536 on some Seagate models. The site's charts don't use it.

### Storage array simulation
Use a fitted Weibull model to estimate data-loss risk for mirrors and RAIDZ over 5–10 years.
- Removed: `cond_fail_prob()` and `simulate_failure_ages()` in `reliability.py` (chance of failing soon, and simulated failure ages). They were only checked on fake drives.

### More spin speed checks
A per-1000-RPM trend, results adjusted for manufacturer, a rerun with `ST3000DM001` included, and 5400 RPM (only one model has 1,000+ drives). See RPM_ANALYSIS.md.

### SSD vs HDD
Only about 4,000 SSDs (26 models, from Q4 2018 on) against ~540k HDDs, so they'd need their own sample.