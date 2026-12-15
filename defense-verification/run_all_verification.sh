#!/usr/bin/env bash
# ==============================================================================
# EVAC-ROUTE Unified Defense Verification & Benchmark Suite
#
# Usage:
#   ./defense-verification/run_all_verification.sh                  # Full suite (Mobile + 90-Trial Benchmark + Backend + Web)
#   ./defense-verification/run_all_verification.sh --revisions-only # Fast run: only the 6 Final Defense Revisions + 90-Trial Benchmark
#   ./defense-verification/run_all_verification.sh --save-report    # Save full timestamped output into defense-verification/reports/
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MOBILE_DIR="$ROOT_DIR/frontend/mobile"
WEB_DIR="$ROOT_DIR/frontend/web"
BACKEND_DIR="$ROOT_DIR/backend"
UTILS_DIR="$MOBILE_DIR/src/utils"

REVISIONS_ONLY=false
SAVE_REPORT=false

for arg in "$@"; do
  case "$arg" in
    --revisions-only) REVISIONS_ONLY=true ;;
    --save-report) SAVE_REPORT=true ;;
    -h|--help)
      sed -n '2,9p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      exit 1
      ;;
  esac
done

run_pipeline() {
  echo "=========================================================================="
  echo " EVAC-ROUTE UNIFIED DEFENSE VERIFICATION SUITE"
  echo " Timestamp : $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo " Mode      : $( $REVISIONS_ONLY && echo 'Final Defense Revisions Only (Fast)' || echo 'Full System Verification (Mobile + Benchmark + Backend + Web)' )"
  echo "=========================================================================="

  # ----------------------------------------------------------------------------
  # PHASE 1: MOBILE ROUTING, TOTP QR, GEO & OFFLINE SQLITE SUITES
  # ----------------------------------------------------------------------------
  echo ""
  echo "--------------------------------------------------------------------------"
  echo " PHASE 1: Mobile Algorithm, Routing, TOTP QR & Offline SQLite Tests"
  echo "--------------------------------------------------------------------------"

  if $REVISIONS_ONLY; then
    echo "[1/4] Rev #1 — Offline Route Freshness & 5-Min Stale Trigger (routeFreshness.test.mjs)"
    node "$UTILS_DIR/routeFreshness.test.mjs"

    echo ""
    echo "[2/4] Rev #2 — A* vs. Dijkstra Unit Parity & Node Pruning (routingComparison.test.mjs)"
    node "$UTILS_DIR/routingComparison.test.mjs"

    echo ""
    echo "[3/4] Rev #1/#2 — 55-Node Zamboanga Arterial Offline Routing & Flood Detour (zamboangaOfflineRouting.test.mjs)"
    node "$UTILS_DIR/zamboangaOfflineRouting.test.mjs"

    echo ""
    echo "[4/4] Rev #3 — Offline QR Canonical Family Deduplication (offlineCheckinQueue.test.mjs)"
    node "$MOBILE_DIR/src/services/offlineCheckinQueue.test.mjs"
  else
    echo "[1/10] Manuscript Ch. IV — A* Earthquake Open-Field Exclusion (astarRouter.facility.test.mjs)"
    node "$UTILS_DIR/astarRouter.facility.test.mjs"

    echo ""
    echo "[2/10] Manuscript Ch. IV / App. F — CDRRMO Hazard Safe-Zone Rules (astarRouter.test.js)"
    node --test "$UTILS_DIR/astarRouter.test.js"

    echo ""
    echo "[3/10] Manuscript App. F — Rotating 5-Second Offline TOTP QR Engine (totpQr.test.mjs)"
    node "$UTILS_DIR/totpQr.test.mjs"

    echo ""
    echo "[4/10] Tactical Rescue Router & Multi-Roadblock Detours (tacticalRescueRouter.test.mjs)"
    node "$UTILS_DIR/tacticalRescueRouter.test.mjs"

    echo ""
    echo "[5/10] Zamboanga City Geo Bounds, Barangays & Hazard Corridors (zamboangaGeo.test.mjs)"
    node "$UTILS_DIR/zamboangaGeo.test.mjs"

    echo ""
    echo "[6/10] Offline SQLite Database, Road Graph Seed & Sync (offlineDb.test.mjs)"
    (cd "$MOBILE_DIR" && node --experimental-sqlite --import ./src/test/registerLoader.js src/services/offlineDb.test.mjs)

    echo ""
    echo "[7/10] Rev #1 — Offline Route Freshness & 5-Min Stale Trigger (routeFreshness.test.mjs)"
    node "$UTILS_DIR/routeFreshness.test.mjs"

    echo ""
    echo "[8/10] Rev #2 — A* vs. Dijkstra Unit Parity & Node Pruning (routingComparison.test.mjs)"
    node "$UTILS_DIR/routingComparison.test.mjs"

    echo ""
    echo "[9/10] Rev #1/#2 — 55-Node Zamboanga Arterial Offline Routing & Flood Detour (zamboangaOfflineRouting.test.mjs)"
    node "$UTILS_DIR/zamboangaOfflineRouting.test.mjs"

    echo ""
    echo "[10/10] Rev #3 — Offline QR Canonical Family Deduplication (offlineCheckinQueue.test.mjs)"
    node "$MOBILE_DIR/src/services/offlineCheckinQueue.test.mjs"
  fi

  # ----------------------------------------------------------------------------
  # PHASE 2: TABLE 21 EMPIRICAL BENCHMARK (90 TRIALS)
  # ----------------------------------------------------------------------------
  echo ""
  echo "--------------------------------------------------------------------------"
  echo " PHASE 2: Table 21 Empirical Benchmark — A* vs. Dijkstra (90 Trials)"
  echo " Graph: 35x35 Zamboanga Urban Lattice (1,225 nodes, 4,760 directed edges)"
  echo "--------------------------------------------------------------------------"
  node "$ROOT_DIR/scripts/benchmark_astar_vs_dijkstra.mjs"

  # ----------------------------------------------------------------------------
  # PHASE 3: BACKEND LARAVEL PEST FEATURE SUITES
  # ----------------------------------------------------------------------------
  echo ""
  echo "--------------------------------------------------------------------------"
  echo " PHASE 3: Backend Laravel Pest Feature Suites"
  echo "--------------------------------------------------------------------------"
  if $REVISIONS_ONLY; then
    (cd "$BACKEND_DIR" && php artisan test \
      tests/Feature/OfflineCheckInDeduplicationTest.php \
      tests/Feature/IncidentConsolidationTest.php \
      tests/Feature/DemographicProfilingTest.php \
      tests/Feature/SupplyDistributionFilterTest.php \
      tests/Feature/DefenseRevisionDemoSeederTest.php)
  else
    (cd "$BACKEND_DIR" && php artisan test)
  fi

  # ----------------------------------------------------------------------------
  # PHASE 4: WEB FRONTEND JEST SUITES (FULL MODE)
  # ----------------------------------------------------------------------------
  if ! $REVISIONS_ONLY; then
    echo ""
    echo "--------------------------------------------------------------------------"
    echo " PHASE 4: Web Frontend Jest Test Suites (Utilities & Pages)"
    echo "--------------------------------------------------------------------------"
    (cd "$WEB_DIR" && npm test -- --watchAll=false --silent)
  fi

  echo ""
  echo "=========================================================================="
  echo " ✅ ALL EVAC-ROUTE VERIFICATION CHECKS PASSED (100%)"
  echo "=========================================================================="
}

if $SAVE_REPORT; then
  mkdir -p "$SCRIPT_DIR/reports"
  REPORT_FILE="$SCRIPT_DIR/reports/verification_$(date '+%Y%m%d_%H%M%S').log"
  run_pipeline | tee "$REPORT_FILE"
  echo "Saved verification report to: $REPORT_FILE"
else
  run_pipeline
fi
