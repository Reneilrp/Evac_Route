#!/usr/bin/env bash
# ==============================================================================
# EVAC-ROUTE Per-Revision Verification Launcher
#
# Usage:
#   ./defense-verification/run_revision.sh 1   # Offline routing freshness + 55-node arterial graph
#   ./defense-verification/run_revision.sh 2   # A* vs. Dijkstra unit test + 90-trial Table 21 benchmark
#   ./defense-verification/run_revision.sh 3   # Offline QR deduplication (Mobile queue + Backend Pest)
#   ./defense-verification/run_revision.sh 4   # Same-area incident auto-merge & manual merge (Pest)
#   ./defense-verification/run_revision.sh 5   # Disaggregated Male/Female/PWD profiling (Pest)
#   ./defense-verification/run_revision.sh 6   # Per-evacuation relief supply filtering (Pest)
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
MOBILE_DIR="$ROOT_DIR/frontend/mobile"
BACKEND_DIR="$ROOT_DIR/backend"

REV="${1:-}"

case "$REV" in
  1)
    echo "=== Revision #1: Offline Routing Freshness (5-Min Stale) & 55-Node Arterial Routing ==="
    node "$MOBILE_DIR/src/utils/routeFreshness.test.mjs"
    node "$MOBILE_DIR/src/utils/zamboangaOfflineRouting.test.mjs"
    ;;
  2)
    echo "=== Revision #2: A* vs. Dijkstra's Algorithm Comparison (Unit Test + 90-Trial Benchmark) ==="
    node "$MOBILE_DIR/src/utils/routingComparison.test.mjs"
    echo ""
    "$SCRIPT_DIR/run_benchmark_90_trials.sh"
    ;;
  3)
    echo "=== Revision #3: Offline QR Scanning Deduplication (Mobile Queue + Backend API) ==="
    node "$MOBILE_DIR/src/services/offlineCheckinQueue.test.mjs"
    echo ""
    (cd "$BACKEND_DIR" && php artisan test tests/Feature/OfflineCheckInDeduplicationTest.php)
    ;;
  4)
    echo "=== Revision #4: Same-Area Incident Report Consolidation & Manual Merge ==="
    (cd "$BACKEND_DIR" && php artisan test tests/Feature/IncidentConsolidationTest.php)
    ;;
  5)
    echo "=== Revision #5: Disaggregated Evacuee / IDP Demographic Profiling (Male/Female/PWD) ==="
    (cd "$BACKEND_DIR" && php artisan test tests/Feature/DemographicProfilingTest.php)
    ;;
  6)
    echo "=== Revision #6: Per-Evacuation Relief Supply Distribution Filtering ==="
    (cd "$BACKEND_DIR" && php artisan test tests/Feature/SupplyDistributionFilterTest.php)
    ;;
  *)
    echo "Usage: $0 <1|2|3|4|5|6>"
    echo "  1 = Offline routing freshness & 55-node Zamboanga arterial routing"
    echo "  2 = A* vs. Dijkstra comparison & 90-trial Table 21 benchmark"
    echo "  3 = Offline QR deduplication (mobile + backend)"
    echo "  4 = Same-area incident consolidation / manual merge"
    echo "  5 = Evacuee demographic profiling (Male/Female/PWD)"
    echo "  6 = Per-evacuation relief supply distribution filtering"
    exit 1
    ;;
esac
