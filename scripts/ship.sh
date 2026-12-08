#!/usr/bin/env bash
# ==============================================================================
# Evac_Route Unified Ship & Release Automation
# Commit -> Push -> Optional .env Sync -> Server Deploy -> Optional EAS OTA
#
# Usage:
#   ./scripts/ship.sh -m "feat: update auth flow"
#   ./scripts/ship.sh -m "fix: login copy" --ota
#   ./scripts/ship.sh --sync-env --ota
#   ./scripts/ship.sh --ota --ota-message "Resident auth copy & OTP update"
#   ./scripts/ship.sh --dry-run --sync-env --ota
#
# Options:
#   -m, --message <msg>      Git commit message (if working tree has changes)
#   --ota                    Publish Expo EAS OTA update to 'preview' branch/environment
#   --ota-message <msg>      Custom EAS update message (defaults to commit msg)
#   --sync-env               Sync backend/.env.production -> VM backend/.env (with backup)
#   --no-tests               Skip pre-flight backend & mobile test suites
#   --skip-deploy            Skip ./deploy.sh (only test, commit, push, and optional OTA)
#   --allow-branch           Allow shipping from a branch other than main
#   --dry-run                Preview all actions without modifying git, VM, or EAS
#   -h, --help               Show this help message
# ==============================================================================

set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VM_HOST="${VM_HOST:-evac-server}"
REMOTE_PATH="${REMOTE_PATH:-/var/www/evac_route}"
LIVE_PING_URL="${LIVE_PING_URL:-https://evacroute.app/api/ping}"

COMMIT_MSG=""
RUN_OTA=false
OTA_MSG=""
SYNC_ENV=false
RUN_TESTS=true
RUN_DEPLOY=true
ALLOW_BRANCH=false
DRY_RUN=false

usage() {
  sed -n '2,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--message)
      COMMIT_MSG="${2:-}"
      shift 2
      ;;
    --ota)
      RUN_OTA=true
      # Backwards-compatible: ignore optional "preview" arg if passed
      if [[ $# -gt 1 && "${2}" == "preview" ]]; then
        shift 2
      else
        shift 1
      fi
      ;;
    --ota-message)
      OTA_MSG="${2:-}"
      shift 2
      ;;
    --sync-env)
      SYNC_ENV=true
      shift 1
      ;;
    --no-tests)
      RUN_TESTS=false
      shift 1
      ;;
    --skip-deploy)
      RUN_DEPLOY=false
      shift 1
      ;;
    --allow-branch)
      ALLOW_BRANCH=true
      shift 1
      ;;
    --dry-run)
      DRY_RUN=true
      shift 1
      ;;
    -h|--help)
      usage
      ;;
    *)
      echo "❌ Unknown argument: $1"
      echo "Run ./scripts/ship.sh --help for usage."
      exit 1
      ;;
  esac
done

run_cmd() {
  if $DRY_RUN; then
    echo "  [dry-run] $*"
  else
    "$@"
  fi
}

cd "$PROJECT_ROOT"

CURRENT_BRANCH="$(git branch --show-current)"
MOBILE_VERSION="$(node -p "require('./frontend/mobile/app.json').expo.version")"
MOBILE_BUILD="$(node -p "require('./frontend/mobile/app.json').expo.android.versionCode")"

echo "=========================================================="
echo "🚀 Evac_Route Ship Pipeline"
echo "   Branch:         $CURRENT_BRANCH"
echo "   Mobile Version: v${MOBILE_VERSION} (runtimeVersion: ${MOBILE_VERSION}, build #${MOBILE_BUILD})"
echo "   Tests:          $RUN_TESTS"
echo "   Sync Prod .env: $SYNC_ENV"
echo "   Server Deploy:  $RUN_DEPLOY"
echo "   EAS OTA:        $($RUN_OTA && echo "preview" || echo "none")"
echo "   Dry Run:        $DRY_RUN"
echo "=========================================================="

if [[ "$CURRENT_BRANCH" != "main" && "$ALLOW_BRANCH" == false ]]; then
  echo "❌ Refusing to ship from branch '$CURRENT_BRANCH' (expected 'main')."
  echo "   Switch to 'main' or pass --allow-branch to override."
  exit 1
fi

# ------------------------------------------------------------------------------
# [1/5] Pre-flight Verification (Backend + Mobile Tests)
# ------------------------------------------------------------------------------
if $RUN_TESTS; then
  echo ""
  echo "🧪 [1/5] Running pre-flight tests..."
  run_cmd bash -c "cd '$PROJECT_ROOT/backend' && php artisan test"
  run_cmd bash -c "cd '$PROJECT_ROOT/frontend/mobile' && npm test"
  echo "✅ Pre-flight tests passed."
else
  echo ""
  echo "⏩ [1/5] Skipping pre-flight tests (--no-tests)."
fi

# ------------------------------------------------------------------------------
# [2/5] Git Commit & Push
# ------------------------------------------------------------------------------
echo ""
echo "📦 [2/5] Checking Git status & pushing to origin/$CURRENT_BRANCH..."

if [[ -n "$(git status --porcelain)" ]]; then
  if [[ -z "$COMMIT_MSG" ]]; then
    if $DRY_RUN; then
      COMMIT_MSG="<commit message required>"
    else
      echo ""
      echo "Uncommitted changes detected:"
      git status --short
      echo ""
      read -r -p "📝 Enter commit message: " COMMIT_MSG
      if [[ -z "$COMMIT_MSG" ]]; then
        echo "❌ Aborted: empty commit message."
        exit 1
      fi
    fi
  fi

  run_cmd git add -A

  # Guard against accidentally committing secret env/key files
  if ! $DRY_RUN; then
    STAGED_SECRETS="$(git diff --cached --name-only | grep -E '(^|/)\.env(\..+)?$|\.(key|keystore|jks|p12)$' | grep -v '\.env\.example$' || true)"
    if [[ -n "$STAGED_SECRETS" ]]; then
      echo "❌ Refusing to commit sensitive file(s):"
      echo "$STAGED_SECRETS"
      git reset HEAD -- . >/dev/null
      exit 1
    fi
  fi

  run_cmd git commit -m "$COMMIT_MSG"
else
  echo "✅ Working tree clean — nothing new to commit."
fi

run_cmd git push origin "$CURRENT_BRANCH"
echo "✅ Git synced with origin/$CURRENT_BRANCH."

# ------------------------------------------------------------------------------
# [3/5] Optional Production .env Sync (for Resend keys / mail config)
# ------------------------------------------------------------------------------
if $SYNC_ENV; then
  echo ""
  echo "🔐 [3/5] Syncing backend/.env.production -> $VM_HOST:$REMOTE_PATH/backend/.env..."
  if [[ ! -f "$PROJECT_ROOT/backend/.env.production" ]]; then
    echo "❌ Missing $PROJECT_ROOT/backend/.env.production"
    exit 1
  fi
  run_cmd ssh "$VM_HOST" "cp -f $REMOTE_PATH/backend/.env $REMOTE_PATH/backend/.env.bak.\$(date +%Y%m%d%H%M%S) 2>/dev/null || true"
  run_cmd scp "$PROJECT_ROOT/backend/.env.production" "$VM_HOST:$REMOTE_PATH/backend/.env"
  run_cmd ssh "$VM_HOST" "cd $REMOTE_PATH/backend && chmod 600 .env && php artisan config:clear && php artisan config:cache"
  echo "✅ Production .env synced and Laravel config re-cached."
else
  echo ""
  echo "⏩ [3/5] Skipping .env sync (pass --sync-env whenever backend/.env.production changes)."
fi

# ------------------------------------------------------------------------------
# [4/5] Web + Backend VM Deployment (deploy.sh)
# ------------------------------------------------------------------------------
if $RUN_DEPLOY; then
  echo ""
  echo "🌐 [4/5] Running ./deploy.sh (Web dist + Backend pull + Migrations + Workers)..."
  run_cmd "$PROJECT_ROOT/deploy.sh"

  echo "🩺 Verifying live API health ($LIVE_PING_URL)..."
  if $DRY_RUN; then
    echo "  [dry-run] curl -sf $LIVE_PING_URL"
  else
    curl -sf "$LIVE_PING_URL" && echo ""
    echo "✅ Live backend responded cleanly."
  fi
else
  echo ""
  echo "⏩ [4/5] Skipping server deploy (--skip-deploy)."
fi

# ------------------------------------------------------------------------------
# [5/5] Optional Expo EAS OTA Update (preview channel/environment only)
# ------------------------------------------------------------------------------
if $RUN_OTA; then
  echo ""
  echo "📱 [5/5] Publishing Expo EAS OTA Update (preview)..."
  echo "   ⚠️  Reminder: app.json uses runtimeVersion policy 'appVersion' (v${MOBILE_VERSION})."
  echo "   Only installed APKs built with v${MOBILE_VERSION} on 'preview' will receive this OTA."

  if ! command -v eas >/dev/null 2>&1; then
    echo "❌ 'eas' CLI not found. Install with: npm install -g eas-cli"
    exit 1
  fi

  FINAL_OTA_MSG="${OTA_MSG:-$(git log -1 --pretty=%s)}"
  echo "   -> Forcing production cloud API/WebSocket env (https://evacroute.app) so local dev .env never leaks into OTA..."
  echo "   -> Pushing OTA to EAS branch 'preview' (environment: 'preview', message: \"$FINAL_OTA_MSG\")..."
  run_cmd bash -c "cd '$PROJECT_ROOT/frontend/mobile' && \
    API_BASE_URL='https://evacroute.app/api' \
    EXPO_PUBLIC_API_URL='https://evacroute.app/api' \
    EXPO_PUBLIC_WEB_URL='https://evacroute.app' \
    EXPO_PUBLIC_ECHO_HOST='evacroute.app' \
    EXPO_PUBLIC_ECHO_PORT='443' \
    EXPO_PUBLIC_ECHO_SCHEME='https' \
    EXPO_PUBLIC_REVERB_APP_KEY='evac-route-key' \
    EXPO_PUBLIC_REVERB_HOST='evacroute.app' \
    EXPO_PUBLIC_REVERB_PORT='443' \
    EXPO_PUBLIC_REVERB_SCHEME='https' \
    eas update --branch preview --environment preview --message \"\$1\" --non-interactive" _ "$FINAL_OTA_MSG"
  echo "✅ EAS OTA update published to preview."
else
  echo ""
  echo "⏩ [5/5] Skipping EAS OTA update (pass --ota to publish to preview)."
fi

echo ""
echo "=========================================================="
echo "🎉 Ship pipeline complete!"
echo "=========================================================="
