# Hard-Drive-Reliability-Analysis
Data Modeling and Simulation project on hard drive reliability, using Backblaze's daily drive reports.

## Team
- Peter Hajj
- Jackson Higgins

## Overview
We build a lifetime record for each drive, fit failure-rate models, and compare:
- spin speed (5700 vs 5900 vs 7200 RPM), overall and within each manufacturer
- Seagate vs Western Digital vs Toshiba

Results are on the website (`site/`) and in the paper (`paper/paper.tex`). Future work is in [ANALYSIS_PLAN](./ANALYSIS_PLAN.md#future-work).

## Tech stack
| Tool | What we use it for |
|---|---|
| Python 3.12 | All the scripts |
| DuckDB (+ `iceberg` and `httpfs` extensions) | Querying the full dataset remotely with SQL |
| pandas + NumPy | Working with query results and writing the CSVs |
| PyArrow | Reading and writing the Parquet files in `rpm_analysis/` |
| SciPy | Confidence intervals for failure rates (`modeling/`) |
| python-dotenv | Loading the Backblaze access keys from `.env` |
| Backblaze Drive Stats | The data: daily reports on every drive in Backblaze's data centers |
| Apache Iceberg on Backblaze B2 | Backblaze's hosted copy of the data that DuckDB reads from |
| Node.js 20+ + Express | Serving the results website (`server.js`) |
| HTML, CSS, JavaScript (SVG charts) | The website pages and charts, no front-end framework |
| LaTeX | The paper |
| Git + GitHub | Version control |
| Claude Code | AI coding assistant, used to help write the scripts and docs |

## Running it
Needs Python 3.12+. From the repo root:

```powershell
# Windows (PowerShell)
.\build.ps1
```
```bash
# Linux / macOS
./build.sh
```
It sets up `.venv` and `.env` the first time, then runs these in order (about 10 minutes, since each one queries the full dataset remotely):

| Step | What it does |
|---|---|
| `connect.py` | Connection test, prints the table's columns |
| `drive_types.py` | Labels models HDD/SSD, boot/data and manufacturer -> `data/drive_models.csv` |
| `check_failed_rows.py` | Checks if failed drives drop out of later reports |
| `build_samples.py` | Builds the maker sample and per-model totals -> `data/samples/` |

It stops at the first step that fails. To run one step alone, activate the venv and run it from inside `scripts/`, e.g. `python build_samples.py`. If PowerShell blocks the script, run `Set-ExecutionPolicy -Scope Process RemoteSigned` first.

Running `build_samples.py` again gives the same files (the seed is fixed).

The spin speed samples and website pages have their own pipeline: see [rpm_analysis/README.md](./rpm_analysis/README.md).

## Modeling
With the venv active, from the repo root:

| Command | What it does |
|---|---|
| `python modeling/refit_without_bad_model.py` | Refits M1b without `ST31500541AS` -> `data/models/m1b_refit_*.csv` |
| `python modeling/test_reliability.py` | Checks the math on fake drives with known answers |

## Website
A small Express app that serves `site/`:

```bash
npm install
npm start        # http://localhost:3000
```

- `site/rpm/`: spin speed, with tabs for the main sample, all eras, and the model check on drives since 2017 (made by `rpm_analysis/make_website.py`)
- `site/manufacturers/`: spin speed for each maker, plus all three compared (made by `rpm_analysis/make_maker_pages.py`)
- `site/assets/nav.js`: the topic list, used for the nav bar and homepage cards
- `/healthz` returns `ok` for uptime checks

## Docs
- [SOURCES](./SOURCES.md): where the data comes from
- [ANALYSIS_PLAN](./ANALYSIS_PLAN.md): what we compared, the samples, and future work
- [MODELS](./MODELS.md): the math behind the models
- [rpm_analysis](./rpm_analysis/README.md): the spin speed pipeline, with the analysis in [RPM_ANALYSIS](./rpm_analysis/RPM_ANALYSIS.md)
