#!/usr/bin/env bash
# ==============================================================================
# EVAC-ROUTE Table 21 Benchmark Launcher: A* vs. Dijkstra's Algorithm (90 Trials)
# Graph: 35x35 Zamboanga City Urban Lattice (1,225 nodes, 4,760 directed edges)
# Scenarios: 3 hazard tiers x 30 deterministic O-D pairs = 90 trials
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=========================================================================="
echo " Table 21 Empirical Benchmark: A* vs. Dijkstra's Algorithm (90 Trials)"
echo " Lattice : 35x35 Zamboanga Urban Grid (1,225 nodes, 4,760 directed edges)"
echo " Bounds  : Lat 6.900..6.955, Lng 122.055..122.105 (Pasonanca -> Poblacion)"
echo " Trials  : 3 hazard scenarios x 30 O-D pairs = 90 trials (+5 JIT warmup)"
echo "=========================================================================="
echo ""

node "$ROOT_DIR/scripts/benchmark_astar_vs_dijkstra.mjs"
