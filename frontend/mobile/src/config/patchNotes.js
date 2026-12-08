/**
 * Mobile Changelog & Patch Notes Hub
 * Detailed historical record of updates, features, and fixes for EvacRoute Mobile.
 */
export const PATCH_NOTES_HISTORY = [
  {
    version: '1.4.2',
    date: 'December 2026',
    title: 'Email OTP Verification, Password Recovery & Auth UI Overhaul',
    badge: 'LATEST RELEASE',
    badgeVariant: 'success',
    highlights: [
      '🔐 Email OTP Verification & Password Recovery: Added VerifyEmail, ForgotPassword, and ResetPassword screens backed by secure 6-digit OTP codes with attempt lockout.',
      '✨ Redesigned Onboarding, Login & Profile Setup: Modernized resident onboarding, authentication, and family profile setup flows with cleaner validation.',
      '🔔 Push Notifications & Query Caching: Integrated Expo push notification registration and React Query caching for faster, more reliable mobile updates.',
    ],
    fixes: [
      'Added legacy resident email binding and verification in ProfileQR.',
      'Improved Sanctum token lifecycle, password change, and logout push-token cleanup.',
    ],
  },
  {
    version: '1.4.1',
    date: 'December 2026',
    title: 'Tactical Roadblock Routing, Rescue HUD Polish & CSWDO Intake Fixes',
    badge: 'STABLE',
    badgeVariant: 'secondary',
    highlights: [
      '🚧 Enhanced Tactical Roadblock Routing: Improved rescue route recalculation and hazard corridor avoidance around active roadblocks on the CDRRMO tactical map.',
      '🧭 Refined Rescue & Resident HUD: Cleaner top HUD layout, action bars, and arrival/shelter-switch modals for faster one-handed field operation.',
      '📋 CSWDO Intake & Donation Alignment: Aligned walk-in intake, shelter day-pass QR scanning, and donation logging payloads with backend validation.',
    ],
    fixes: [
      'Fixed ReferenceError in EarthquakeWarningModal by passing activeUserLocation reliably.',
      'Hardened coordinate parsers across SOS, incident pinning, and QR scan flows.',
      'Improved offline SQLite sync reliability and resolved mobile lint issues.',
    ],
  },
  {
    version: '1.4.0',
    date: 'November 2026',
    title: 'CDRRMO Overhaul, Anti-Duplication QR & Adaptive Seismic Routing',
    badge: 'STABLE',
    badgeVariant: 'secondary',
    highlights: [
      '🛡️ Standardized IDP Terminology: Complete transition to official Internally Displaced Persons (IDP) humanitarian standards across resident profiles, check-in flows, and EOC dashboards.',
      '🏟️ Hazard-Specific Safe Zone Routing: A* pathfinding strictly disqualifies covered courts and multi-story concrete buildings during earthquakes, directing IDPs exclusively to unroofed open fields.',
      '🌊 Adaptive Coastal Tsunami Broadcast: Automated distinction alerting coastal barangays (Campo Islam, Baliwasan, Mariki, Rio Hondo, Cawa-Cawa, Labuan) to evacuate inland to KCC Mall & higher ground.',
      '📱 Cryptographic TOTP QR Pass: Offline-first HMAC-SHA256 digital pass with anti-duplication pre-check protection preventing same-day cross-shelter relief claims.',
      '🌧️ Tumaga River Early Warning: Tiered 15m (Low), 30m (Medium), and 45m (High) rainfall duration modeling activating flood hazards before downstream submersion.',
    ],
    fixes: [
      'Optimized SQLite offline database synchronization with danger distance multipliers.',
      'Updated mobile QR presentation and scanner with dynamic headcount adjustment.',
    ],
  },
  {
    version: '1.3.1',
    date: 'November 2026',
    title: 'Disaster Hazard Semantic Color Mapping & Fleet Operations Polish',
    badge: 'STABLE',
    badgeVariant: 'secondary',
    highlights: [
      '🌊 Standardized Disaster Hazard Color Semantics: Flood hazards rendered in Blue (#0284c7), Fire in Red (#dc2626), and Landslides in Earth Brown (#8B4513) across resident evacuation and CDRRMO tactical rescue maps.',
      '🚑 Multi-Crew Fleet Details Modal: Full crew inspection displaying assigned Captain, lead medics, drivers, and rescue swimmers with real-time operational status.',
      '📱 Enhanced Fleet Readiness Controls: In-place Standby and Off-Duty toggle with instant map marker synchronization.',
    ],
    fixes: [
      'Resolved container clipping and added responsive vertical scrolling on CDRRMO Fleet Management Console.',
      'Updated resident hazard layers to use semantic hazard color tokens with Mapbox match fallbacks.',
    ],
  },
  {
    version: '1.3.0',
    date: 'November 2026',
    title: 'Dynamic SOS Dispatch Simulation & Tactical Staging',
    badge: 'STABLE',
    badgeVariant: 'secondary',
    highlights: [
      '⚡ Dynamic SOS Rescuer Simulator: Directly binds tactical routing to actual resident SOS distress calls dispatched from CDRRMO Web.',
      '🌊 Shoreline Staging Handover: Boat Alpha can stage evacuees at designated shoreline safe points and immediately return to flood zones.',
      '🔄 In-App OTA Update Engine: Seamless Over-The-Air patching with zero manual APK re-downloads via EAS Updates.',
      '🛡️ 20-Meter Proximity Geofencing: Automated arrival detection and CSWDO intake handover with hands-free step transitions.',
      '📋 Dedicated Patch Notes Hub: View full release notes, build metadata, and manual update checks in Settings.',
    ],
    fixes: [
      'Resolved JSX newline parsing warnings in Disaster Warning and Proximity modals.',
      'Eliminated native bridge re-tessellation bottlenecks during 10m/s simulation navigation.',
      'Synchronized vehicle marker telemetry with CDRRMO Web Map at a 3-second heartbeat.',
    ],
  },
  {
    version: '1.2.4',
    date: 'October 2026',
    title: 'Disaster Risk Awareness & Multi-Roadblock Detour Engine',
    badge: 'STABLE',
    badgeVariant: 'secondary',
    highlights: [
      '🚧 Dynamic Roadblock Reporting: On-the-fly obstruction injection with real-time A* path recalculation.',
      '🌊 Multi-Hazard Penetrability Matrix: Boat Alpha navigates deep waters; 4x4 trucks wade medium floods.',
      '📍 Strategic Zamboanga City Clamping: Guaranteed in-bounds GPS coordinates across all emulators and field devices.',
    ],
    fixes: [
      'Refined TOTP QR intake scanning with live cryptographic HMAC SHA-256 validation.',
      'Hardened safe check-in offline queue with SQLite fallback during cellular blackouts.',
    ],
  },
  {
    version: '1.2.0',
    date: 'October 2026',
    title: 'Tactical Search & Rescue (QRT) Launch',
    badge: 'ARCHIVE',
    badgeVariant: 'secondary',
    highlights: [
      '🚤 Rescue Duty Command Hub with live mission dispatches.',
      '🗺️ Mapbox 3D Tactical Navigation with speed presets (1x, 2x, 5x).',
      '📦 CSWDO Relief Goods Intake Scanner & Distribution Desk.',
    ],
    fixes: [
      'Initial release of unified DRRM response for Zamboanga City.',
    ],
  },
];

export default PATCH_NOTES_HISTORY;
