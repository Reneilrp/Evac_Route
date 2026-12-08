# Evac_Route Scripts & Release Cheatsheet

Quick reference for choosing the right script for committing, deploying, updating mobile versions, pushing Expo EAS OTA updates, and verifying production.

---

## Quick Decision Table — Which Script Do I Need?

| What you want to do | Command to run |
|---|---|
| **Normal code update** (Backend / Web) -> test, commit, push, deploy | `./scripts/ship.sh -m "your commit message"` |
| **Mobile JS / UI / copy fix** (same `app.json` version) -> commit, push, deploy + **Expo OTA (`preview`)** | `./scripts/ship.sh -m "your commit message" --ota` |
| **Publish Expo OTA (`preview`) only** (already committed & deployed) | `./scripts/ship.sh --no-tests --skip-deploy --ota` |
| **Sync updated `backend/.env.production`** (e.g., Resend keys) + deploy | `./scripts/ship.sh --sync-env` |
| **Preview what `ship.sh` will do** without touching git, VM, or EAS | `./scripts/ship.sh --dry-run --sync-env --ota` |
| **Deploy VM only** (code already pushed to `origin/main`, no OTA) | `./deploy.sh` |
| **Bump mobile version** across Mobile + Web + `version.json` (before a new APK build) | `node scripts/set-mobile-version.mjs 1.4.3 "105 MB" "December 2026"` |
| **Verify live backend APIs** after deploy | `node scripts/verify-deployed-backend.mjs` |
| **Verify live APK download** & SHA-256 checksum | `node scripts/verify-release.mjs` |

---

## 1. `scripts/ship.sh` — Unified Release Pipeline (Recommended)

Automates the full flow in 5 steps:
1. **Pre-flight tests:** Runs `php artisan test` (backend) and `npm test` (mobile).
2. **Safe Git commit & push:** Blocks committing `.env*` / `*.key` secrets, commits changes if any, and pushes to `origin/main`.
3. **Optional `.env` sync (`--sync-env`):** Backs up remote `backend/.env`, copies `backend/.env.production` to VM, and re-caches Laravel config.
4. **Server deploy:** Runs root `./deploy.sh` and checks `https://evacroute.app/api/ping`.
5. **Optional Expo OTA (`--ota`):** Runs `eas update --branch preview --environment preview --non-interactive` in `frontend/mobile`.

### Flags Reference

| Flag | Purpose |
|---|---|
| `-m, --message "<msg>"` | Commit message (prompts interactively if omitted and changes exist) |
| `--ota` | Publish Expo EAS OTA update to `preview` (branch & environment) |
| `--ota-message "<msg>"` | Custom EAS update message (defaults to latest git commit subject) |
| `--sync-env` | Copy `backend/.env.production` to VM `backend/.env` (with remote backup) |
| `--no-tests` | Skip backend & mobile tests |
| `--skip-deploy` | Skip `./deploy.sh` (only git + optional OTA) |
| `--allow-branch` | Allow shipping from a branch other than `main` |
| `--dry-run` | Print every command without executing anything |

---

## 2. When to Use `eas update` (`--ota`) vs. New APK (`eas build`)

`frontend/mobile/app.json` uses `"runtimeVersion": { "policy": "appVersion" }`.

- **Use `--ota` (`eas update` to `preview`)** when:
  - You only changed JavaScript/JSX, styles, copy, or API calls.
  - You did **not** bump `app.json` `version` and did **not** add new native Expo/React Native packages.
  - Installed phones already have the matching `app.json` version (e.g., `v1.4.2` APK receives `v1.4.2` OTAs).
- **Build a new APK** when:
  - You bumped `app.json` `version` (e.g., `1.4.1` -> `1.4.2`), OR
  - You installed/updated a native library or changed `app.json` native permissions/plugins.

### Full New APK Release Flow
```bash
# 1. Bump version across mobile, web, and version.json
node scripts/set-mobile-version.mjs 1.4.3 "105 MB" "December 2026"

# 2. Build the new Android APK on EAS (preview channel)
cd frontend/mobile && eas build --platform android --profile preview
cd ../..

# 3. Place the downloaded APK into backend/public/downloads/EvacRoute.apk

# 4. Commit, push, and deploy (syncs the new APK to https://evacroute.app/downloads/EvacRoute.apk)
./scripts/ship.sh -m "chore(release): bump mobile to v1.4.3"

# 5. Verify live backend & APK download
node scripts/verify-deployed-backend.mjs
node scripts/verify-release.mjs
```

---

## 3. Other Scripts in This Repo

- **`./deploy.sh`** *(repo root, gitignored)* — Builds `frontend/web/dist`, SSHs into `evac-server` to `git pull origin main`, runs conditional `composer install`, caches Laravel config/routes/views, runs `php artisan migrate --force` + `RescueFleetSeeder`, rsyncs `dist/` and `backend/public/downloads/`, and restarts Reverb/queue/PHP-FPM/Nginx.
- **`scripts/set-mobile-version.mjs`** — Keeps `version.json`, `frontend/mobile/app.json`, `frontend/mobile/package.json`, `frontend/mobile/src/config/version.js`, and `frontend/web/src/config/mobileRelease.js` synchronized to one version and incremented Android `versionCode`.
- **`scripts/verify-deployed-backend.mjs`** — Checks HTTP 200 JSON responses & latency on live `/api/ping`, `/api/public-stats`, `/api/shelters/active`, `/api/hazards`, and `/api/road-network`.
- **`scripts/verify-release.mjs`** — Downloads `https://evacroute.app/downloads/EvacRoute.apk` and prints its byte size and SHA-256 checksum.
- **`scripts/*.py`** *(gitignored local utilities)* — Document generation helpers for UAT forms and recording guides.
