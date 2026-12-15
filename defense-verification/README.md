# EVAC-ROUTE Unified Defense Verification & Benchmark Center

This folder is the **single command center** for running and auditing every automated test, empirical benchmark, and verification check referenced in the **EVAC-ROUTE Master Manuscript** and the **6 Final Defense Panel Revisions**.

> **Why aren't the `.php` and `.test.mjs` source files physically moved here?**
> Laravel's Pest runner requires feature tests to stay in `backend/tests/Feature/` (PSR-4 autoloading), and React Native mobile tests import sibling modules using relative `./` paths inside `frontend/mobile/src/`. Keeping the test source files in place and orchestrating them from `defense-verification/` lets you run **everything from one folder** without breaking `php artisan test`, `npm test`, or `scripts/ship.sh`.

---

## 1. Quick Start — What Happens When I Run Each Script?

| Command | What It Is For & What It Does | Runtime |
|---|---|---|
| `./defense-verification/run_all_verification.sh` | **Full System Audit (Recommended before defense):** Runs all **10** mobile algorithm/SQLite suites, the **90-trial A\* vs. Dijkstra benchmark**, all **196** Laravel backend Pest tests, and all **7** Web Jest suites (**55** tests). Exits `0` only if 100% pass. | ~20–25s |
| `./defense-verification/run_all_verification.sh --revisions-only` | **Fast Panel Demo Run:** Runs only the tests covering the **6 Final Defense Revisions** plus the **90-trial A\* vs. Dijkstra benchmark**. Ideal to run live in front of panelists. | ~3–5s |
| `./defense-verification/run_all_verification.sh --save-report` | Runs the full audit **and saves a timestamped proof log** inside `defense-verification/reports/verification_YYYYMMDD_HHMMSS.log`. | ~25s |
| `./defense-verification/run_benchmark_90_trials.sh` | **Manuscript Table 21 Live Proof:** Runs the exact 90-trial head-to-head comparison between **A\*** and **Dijkstra's algorithm** over a `1,225`-node / `4,760`-edge Zamboanga urban lattice and prints latency, expanded nodes, node reduction, speedup, and optimal cost match. | ~1s |
| `./defense-verification/run_revision.sh <1..6>` | **Targeted Single-Revision Proof:** Runs only the automated test(s) for one specific panel revision (`1` through `6`). | ~1–2s |

---

## 2. Explaining Table 21 ("Across All 90 Trials") to Panelists

If a panelist asks *"Where did the 90 trials in Table 21 come from, and how many nodes/edges were tested?"*, run `./defense-verification/run_benchmark_90_trials.sh` and cite these exact specifications from `scripts/benchmark_astar_vs_dijkstra.mjs` + `frontend/mobile/src/utils/routingComparison.js`:

- **Controlled Graph Size:** **35 × 35 Zamboanga City Urban Road Lattice**
  - **1,225 nodes** (`35 × 35` grid intersections)
  - **4,760 directed edges** (`4-neighbor` cardinal links with Haversine edge distances in `km` and 3-point geometry)
  - **Geographic Bounding Box:** `Lat 6.900°–6.955° N`, `Lng 122.055°–122.105° E` (spanning Pasonanca → Tumaga → Tetuan → Tugbungan → Poblacion)
  - **Topographical Catch-Basin Tagging:** Low-lying river-basin edges (`r < 14, 12 < c < 26`) are tagged `flood_susceptibility = 'high'` and `min_elevation_meters = 2.5m` (vs. `14.0m` upland) so the `1.3×` catch-basin flood penalty is actively exercised.
- **Why 90 Trials?**
  - **30 deterministic Origin–Destination pairs** × **3 hazard scenarios** = **90 total trials** (preceded by a 5-pair V8 JIT warmup):
    1. **Low Flood (`<15 cm`) — Pedestrian** (30 trials; 1 active flood zone, `220m` radius)
    2. **Moderate–High Flood (`15–30+ cm`) — Motorcycle** (30 trials; `350m` medium + `300m` high flood zones)
    3. **Multi-Hazard Exclusion (Flood + Fire + Earthquake) — Car** (30 trials; `400m` flood + `350m` fire + `300m` quake zones)
- **What Is Proven:**
  - Both A\* (`f(n) = g(n) + h(n)` with admissible Haversine `h(n)`) and Dijkstra's (`h(n) = 0`) run on the **exact same graph and exact same hazard cost multipliers**.
  - **Deterministic Result:** A\* expands **69.6% fewer nodes** (`245.4` vs. `808.7` mean nodes), runs **~2.5× faster** (`~1.1–1.2 ms` vs. `~2.8–2.9 ms`), and achieves **100% optimal path cost agreement** across all 90 trials.

### Road Graph Comparison Across the Codebase
| Graph | Nodes | Edges | Purpose | Source File |
|---|---:|---:|---|---|
| **Table 21 Benchmark Lattice** | 1,225 | 4,760 directed | Controlled 90-trial A\* vs. Dijkstra stress benchmark | `scripts/benchmark_astar_vs_dijkstra.mjs` |
| **Offline Mobile Arterial Graph** | 55 | 148 directed (74 corridors) | Live offline Zamboanga-wide barangay & highway A\* routing (West Coast, Urban, Pasonanca–Muruk–Capisan, MCLL East Coast) | `frontend/mobile/src/utils/zamboangaRoadGraph.js` |
| **Legacy SQLite Seed Graph** | 9 | 18 directed | Initial Tetuan–Tugbungan–Baliwasan offline DB schema test seed | `frontend/mobile/src/services/offlineDb.js` |

---

## 3. Complete Test Inventory Mapped to Manuscript & Panel Revisions

### A. Final Defense Revisions (#1–#6)
| Rev # | Panel Revision | Shortcut Command | Underlying Test File(s) | What Passing Proves |
|---|---|---|---|---|
| **1** | **Offline Routing Freshness (5-Min Stale) & Arterial Offline Routing** | `./defense-verification/run_revision.sh 1` | `frontend/mobile/src/utils/routeFreshness.test.mjs`<br>`frontend/mobile/src/utils/zamboangaOfflineRouting.test.mjs` | Flags routes stale at ≥5 mins, guards clock skew/`NaN`, triggers auto-recalc on hazard/reconnect/movement, routes Pasonanca→Muruk along the 55-node arterial graph (no L-shape), and detours around high floods. |
| **2** | **A\* vs. Dijkstra's Algorithm Comparison (Ch. II & IV)** | `./defense-verification/run_revision.sh 2` | `frontend/mobile/src/utils/routingComparison.test.mjs`<br>`scripts/benchmark_astar_vs_dijkstra.mjs` | Proves A\* matches Dijkstra's optimal path cost 100% while pruning 69.6% of expanded nodes across 90 trials. |
| **3** | **Offline QR Scanning Deduplication** | `./defense-verification/run_revision.sh 3` | `frontend/mobile/src/services/offlineCheckinQueue.test.mjs`<br>`backend/tests/Feature/OfflineCheckInDeduplicationTest.php` | Blocks duplicate offline scans even when 5s TOTP HMAC rotates, blocks rescans after queue flush via 12h ledger, prevents server double-count/accidental checkout (`duplicate_blocked`), and accepts cryptographically valid offline-synced TOTP tokens up to 24h after blackout capture. |
| **4** | **Consolidate / Merge Same-Area Incident Reports** | `./defense-verification/run_revision.sh 4` | `backend/tests/Feature/IncidentConsolidationTest.php` | Auto-compiles non-SOS same-hazard reports within 250m/60m (escalating severity & merging notes), keeps >250m reports separate, **never** merges `EMERGENCY SOS` calls, and verifies manual admin `POST /api/incidents/merge`. |
| **5** | **Disaggregated Evacuee / IDP Demographic Profiling (Male/Female/PWD)** | `./defense-verification/run_revision.sh 5` | `backend/tests/Feature/DemographicProfilingTest.php` | Persists `head_sex`, `male_count`, `female_count`, `pwd_count`, `senior_count`, `infant_count`, `pregnant_lactating_count`; rejects counts exceeding `headcount` with `422`; verifies Registry `has_pwd`/`sex` filters and SitRep active IDP demographic totals. |
| **6** | **Filter Relief Supplies Distributed per Evacuation** | `./defense-verification/run_revision.sh 6` | `backend/tests/Feature/SupplyDistributionFilterTest.php` | Verifies `GET /api/reports/supplies-distributed` combining QR ration claims, NFI checklists, and delivered dispatches; tests `shelter_id`, `date_from`/`date_to`, and `category` filters; verifies `422` on malformed dates and `403` for residents. |

### B. Core Manuscript & System Regression Suites (Run by `run_all_verification.sh`)
- **Mobile Core Suites (`frontend/mobile/src/`):**
  - `astarRouter.facility.test.mjs` — Strictly excludes covered courts/enclosed buildings during earthquakes in favor of open fields *(Manuscript Abstract, Ch. IV, Ch. V)*.
  - `astarRouter.test.js` — CDRRMO hazard-specific safe zones (earthquake open fields, flood high-elevation prioritization, custom CDRRMO safe-zone pin).
  - `totpQr.test.mjs` — SHA-256 rotating 5-second TOTP QR payload generation, parsing, and anti-replay checks *(Manuscript Appendix F)*.
  - `tacticalRescueRouter.test.mjs` — Rescuer vehicle flood penetrability (boats vs. 4×4 trucks) and chained field roadblock detours.
  - `zamboangaGeo.test.mjs` — Zamboanga City coordinate clamping, nearest barangay geocoding, and road hazard corridor LineStrings.
  - `offlineDb.test.mjs` — SQLite schema initialization, shelter/hazard caching, road network sync, and cache metadata.
- **Backend Full Pest Suite (`backend/tests/Feature/` — 34 files, 196 tests):**
  - Covers all 5 revision feature tests + `DefenseRevisionDemoSeederTest.php` + 29 core platform suites (auth OTP, RBAC security, CDRRMO validation, CSWDO rations & inventory locking, rescue dispatch lifecycle, proactive weather/flood alerts, SitRep & printable PDFs).
- **Web Frontend Jest Suite (`frontend/web/src/` — 7 files, 55 tests):**
  - Covers `mapHelper.test.js`, `dispatchHelper.test.js`, `printHelper.test.js`, `landing_modular.test.jsx`, `theme_map_style.test.jsx`, `eoc_decision_intake.test.jsx`, and `web_fixes.test.jsx`.

---

## 4. Saved Audit Reports

Passing `--save-report` writes a complete timestamped verification transcript into `defense-verification/reports/` (gitignored so logs do not clutter version control):

```bash
./defense-verification/run_all_verification.sh --save-report
```
