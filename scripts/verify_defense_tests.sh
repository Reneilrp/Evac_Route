#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UTILS_DIR="$ROOT_DIR/frontend/mobile/src/utils"

echo "=================================================================="
echo " EVAC-ROUTE Automated Routing, TOTP QR & Geo Verification Suite"
echo "=================================================================="

echo ""
echo "[1/5] A* Earthquake Open-Field Exclusion (astarRouter.facility.test.mjs)"
node "$UTILS_DIR/astarRouter.facility.test.mjs"

echo ""
echo "[2/5] CDRRMO Hazard-Specific Safe-Zone Rules (astarRouter.test.js)"
node --test "$UTILS_DIR/astarRouter.test.js"

echo ""
echo "[3/5] Offline 5-Second Rotating TOTP QR Engine (totpQr.test.mjs)"
node "$UTILS_DIR/totpQr.test.mjs"

echo ""
echo "[4/5] Tactical Rescue Router & Roadblock Detours (tacticalRescueRouter.test.mjs)"
node "$UTILS_DIR/tacticalRescueRouter.test.mjs"

echo ""
echo "[5/5] Zamboanga Geo, Barangay Lookup & Corridor Lines (zamboangaGeo.test.mjs)"
node "$UTILS_DIR/zamboangaGeo.test.mjs"

echo ""
echo "=================================================================="
echo " ALL 5 AUTOMATED VERIFICATION SUITES PASSED (100%)"
echo "=================================================================="
