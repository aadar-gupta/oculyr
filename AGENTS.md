# Oculyr engineering rules

## Delivery workflow

- Read this file and `docs/IMPLEMENTATION.md` before making changes. The user's master specification defines product scope.
- Work on one checkpoint at a time. Stop after each checkpoint, report validation and remaining limitations, suggest a commit message, and wait for explicit continuation.
- Keep Studio and Live frontend changes in separate checkpoints, including authentication, pairing, deployment integration, and browser tests. Shared packages/backend may have their own checkpoints.
- Never commit, amend history, push, deploy, purchase domains, or create paid resources without explicit permission for that action. The user makes milestone commits.
- Update the implementation evidence log after each checkpoint. Planned, implemented, tested, blocked, and hardware-verified are distinct states.
- Future iOS/Android apps are optional and documented in `docs/MOBILE.md`; do not scaffold them or make them prerequisites for the web MVP.

## Architecture

- Use npm workspaces and strict TypeScript. Preserve the root lockfile; do not commit dependency directories or build output.
- `apps/studio`: text library/editor, React Router, Tailwind, authentication/account settings, and explicit saved-text session QR generation. QR2 replaces the receiver-code sender; legacy backend/shared routes remain until QR4. Dashboard and setlists are retired.
- `apps/live`: lightweight wearable UI, official Meta UI Toolkit, one-time complete-text handoff and independent in-memory performance. Do not integrate the legacy owner-wide device API.
- `packages/shared-types`: transport/domain types, runtime validation, timing limits, reusable branding constants.
- `packages/sync`: framework-independent playback/tap logic. No React, DOM, network, storage, or Supabase dependencies.
- `packages/api-client`: transport interfaces/adapters and response validation; do not couple shared domain logic to browser storage.
- `supabase`: migrations, RLS, transactional operations, Edge Functions, and backend security tests.
- Keep sample/local data explicitly labeled. Never report local demo data as synchronized or authenticated.
- Latest approved direction is Studio-generated session QR → Live scans to receive on supporting phone/desktop browsers. Studio owns saved texts/settings; Live receives one reviewed snapshot, not a library or continuing account credential. Deliver QR-offer backend/shared foundation, Studio QR generator, Live scanner/player and obsolete protocol retirement as separate checkpoints. Receiver-first 10a/10b remain temporary compatibility, not the requested final QR UX.

## Playback correctness

- Use absolute timelines and an injectable monotonic clock defaulting to `performance.now()`. Timers request updates; they are not the source of elapsed time.
- Preserve independent BPM, time, and manual settings when switching modes. Keep the current cue during mid-performance mode changes.
- Centralize BPM bounds 1–300, default 120, default beats per cue 4, and maximum cue duration 600,000 ms. Validate finite numeric inputs; preserve fractional beats and decimal durations.
- Standard time choices are 1–59 seconds followed by 1–10 whole minutes. Custom dashboard/tap durations must remain within explicitly defined bounds.
- Tap measurement uses at most eight valid intervals and requires at least four accepted taps. Reject non-monotonic/duplicate input; use separate BPM/time reset thresholds. Show instability and range boundaries instead of silently clamping.
- One select activation causes one action. Prefer the Toolkit button's single `onClick`; do not attach a second Enter-to-click path or time-based click debounce.
- Download the complete script before playback. Playback must not depend on cue-by-cue requests or an open network connection.
- For received sessions, BPM scrolling/tap, Time and Manual changes remain local to that session; no cloud Save default or automatic refresh/write-back. Preserve the existing content-type mode policy and independent presets.
- Live End session must stop the engine, cancel pending work and clear received content, session adjustments and proof references, returning to idle receive. Reload/closing loses the session. Leaving a help/timing screen is not implicitly a destructive session end. This UI is implemented only in its Live checkpoint, not inferred from backend/client tests.
- BPM is a local clock, not automatic synchronization to external music.
- Round application-selected, displayed and saved BPM values to whole numbers. Keep raw tap intervals/averages, fractional beats and decimal time durations precise; do not clamp invalid measurements silently.
- Live flow: select track → sync method. BPM offers manual adjustment or tap sync; Time opens duration adjustment; Manual opens lyrics immediately. Continue/Confirm opens lyrics directly. Keep Home and the settings cog globally available, and Adjust sync on the performance screen; adjusting sync preserves the current cue.
- Studio and Live content types: Song uses a music-note icon and offers BPM/Manual; Speech uses a speech-bubble icon and offers Manual/Time. Reject unavailable modes at selection/application boundaries and guard direct URLs and stale defaults without deleting independent presets or per-cue overrides. Timed Text (timer icon, SRT/manual timestamps and timestamp-driven playback) is deferred until post-deployment v2; do not add it to the MVP.
- Keep Live timing's main view simple: directional/optional drag adjustment, a circular checkmark to confirm, and Options for tap sync/Advanced. Exact entry, beats per cue, start offset and optional count-in belong in Advanced. Move explanatory gesture/field instructions into the screen-specific `?` popup; retain labels, values and error/boundary feedback. Opening help pauses playback and closing it never silently resumes. Studio implementation remains a separate checkpoint.

## Meta platform

- Before wearable changes, read official documentation and relevant toolkit guidance; never invent proprietary events or APIs.
- Sources: https://developers.meta.com/wearables/web-apps/ and https://wearables.developer.meta.com/docs/develop/webapps/.
- Reference checkouts live outside this repository at `~/Developer/reference/meta-wearables-webapp` and `~/Developer/reference/meta-ray-ban-display-ui-toolkit-web`. Re-read their relevant skill guidance before UI implementation. Do not copy or mutate reference repositories.
- Consume published `@wearables-ui-toolkit/mrbd` and, when used, `@wearables-ui-toolkit/icons` public exports. No local checkout aliases, implementation imports, dependency patches, or manually imported toolkit stylesheet.
- Render inside the Toolkit `App`; use semantic tokens and documented component props. Centralize Oculyr branding without overriding component internals.
- Validate at 600 × 600 but size from the available viewport. Use the toolkit window-background token, visible focus, high-contrast text, and intentional overflow.
- Let the Toolkit/browser handle ordinary arrow navigation and select. Preserve system Back and reserved gestures; keep meaningful history within the documented five-entry limit.
- Continuous drag is optional, must follow official opt-in rules, and must retain discrete directional alternatives.
- Feature-detect storage/offline capabilities; catch failures and eviction. Stop unnecessary UI updates, polling, and listeners when hidden/unmounted.
- Meta's published web-app build capability guide lists camera access as unsupported on glasses. The selected Studio-QR → Live-camera flow targets supporting phone/desktop browsers, with a local payload-paste fallback; useful camera-free glasses loading needs its own reviewed UX. Never claim a desktop camera fixture proves glasses scanning or treat native app-install QR recognition as a web-app camera API.
- Do not assume background execution, wake locks, display persistence, secure durable token storage, or continuity through suspension. Record device evidence before claiming support.
- Never claim the official simulator or physical hardware was tested unless actually used. Browser emulation alone is neither.

## Security

- Never print or commit secrets, private environment files, device credentials, or authorization headers. Never expose database passwords or service-role/secret keys through `VITE_*`.
- Commit only placeholder environment examples. Keep `node_modules/`, generated output, private env files, and test artifacts ignored.
- Enforce RLS on every user-owned table, including indirect ownership and owner-consistent cross-table references.
- Server endpoints must authenticate and authorize each operation. Validate bodies, bound payloads, apply rate limits, redact logs, and use restrictive CORS.
- Studio-issued `oculyr-text:1` offer QRs intentionally carry a random 256-bit, single-use bearer claim capability for one owner/version-checked immutable snapshot, expiring after ten minutes. Anyone who copies it can claim first before expiry/cancellation; warn explicitly in the generator. Store only its purpose-separated digest server-side; never use an encrypted text ID as authorization. Atomic claim clears payload/digest authority; no device row or continuing credential is issued.
- Keep QR claim capabilities in private memory only, clear local copies on expiry/disposal/logout/known terminal status, never put them in URLs/logs/caches/artifacts, and recognize `oculyr_claim_v1_` in redaction. Hide/forget is not cancellation; owner cancellation returns the actual terminal state, including already claimed. Lost claim responses require a new QR, never automatic replay. Uncertain issuance exposes only a safe offer ID for owner status/cancellation, never a recovered secret.
- Studio renders QR modules locally to a canvas; no image service, download, URL, clipboard or storage copy. Hide/Show only affects visibility; route exit forgets local capabilities but retains safe in-memory status/cancellation targets for the sign-in, including a late issuance response. No background status polling. Generate requires acknowledged saved-version review; uncertain issuance is never automatically repeated.
- The earlier `oculyr-session:1` receiver-first QR remains only a public request locator and must never authorize the new offer claim API. Preserve protocol separation while both remain tested before explicit retirement.
- Do not automatically replay an uncertain consume response; create a fresh handoff. Keep handoff proofs and private snapshots out of ordinary storage, caches, logs, URLs and test artifacts. Local session ending cannot erase references already copied elsewhere or remotely recall an offline reader. Studio cancellation affects only an undelivered handoff.
- Handoff quotas commit separately from operations and remain independent of the temporary legacy device budgets. Expiry revokes access immediately; bounded cleanup on request traffic is not a scheduled retention/erasure guarantee.
- Until retirement, legacy device pairing retains expiring codes, high-entropy secret proof, server-side credential hashes, atomic single-use approval/exchange, persistent rate limits, and revocation checks.
- Connect account routes retain gateway JWT verification and verify the user with Auth. Only the device/proof function disables gateway JWT checks, and every protected operation still authorizes through service-only SQL transactions. Decoding a JWT in the client is an owner-binding check, not server authentication.
- Device quotas follow the stable device ID, not a rotating credential hash. Failed attempts consume separately committed PostgreSQL budgets. Never trust caller-supplied forwarded-IP headers; the current implementation deliberately uses a conservative shared source bucket until ingress provenance is established.
- Device requests never receive a database service key or arbitrary owner access. Derive ownership from verified credentials.
- Revocation stops future authorized requests; it cannot erase a script already downloaded onto an offline device.
- Do not persist device bearer credentials in ordinary Web Storage without an explicit threat model and documented limitation.
- Connect proofs/credentials remain in memory; do not automatically replay exchange or rotation after an uncertain response. Lost credentials require re-pairing. Keep downloaded private content and one-time credentials out of caches, logs, URLs and test artifacts.
- Studio uses the SDK's namespaced user-session storage only; authenticated document content remains account-scoped in memory and is never written to the browser-local workspace key. Keep data clients bound to the verified owner/generation and last server-verified token; ignore stale responses and clear private state on logout/account changes. A cloud failure never silently substitutes local samples.
- Studio sending uses the acknowledged saved record, not an optimistic UI version or a successful return from `flush()`. Dirty/conflicting/changed text invalidates review; recheck the captured saved record and server version before attachment. Keep uncertain send receipts cancellable and never label offered text as received/playing. Effect-owned clients must survive Strict Mode restart without reviving old responses.

## Quality gates

- After every checkpoint run accumulated unit tests, relevant lint/typechecks, and both production builds. Fix regressions before marking work complete.
- Baseline commands: `npm run build` and `npm run lint --workspaces --if-present`.
- `npm run ci` runs strict package/test/Deno typechecks, package/app/Edge lint, Vitest coverage, both production builds, both frontend local Playwright suites, the required local database suite, real Studio Auth/cloud checks and real Connect HTTP tests. Docker and Deno 2.9.0 are required. Install Chromium with `npm exec -w apps/live -- playwright install chromium` before local browser checks. `npm test` runs Vitest; `npm run test:watch` is available for local development.
- All automated suites must run on every GitHub push and pull request. Extend `.github/workflows/quality-checks.yml` as browser/backend suites arrive; do not hide missing or failing suites behind optional commands, skipped tests, or placeholders.
- CI covers shared packages, both frontend builds/lint, local production-browser checks, database security, real local Studio Auth/cloud flows and the pinned official Meta structure validator for Live. Do not describe unimplemented device pairing/transport, simulator or hardware tests as passing.
- Minimum shared-package coverage is 90% statements/lines/functions and 85% branches. Improve tests rather than lowering thresholds to make CI pass.
- Backend tests use local Supabase and isolated users. Never reset a remote database or use production credentials for tests.
- Use `npm run test:db` for fresh local migrations, SQL lint, rollback-isolated pgTAP and concurrent-save tests; it resets only `oculyr-local`. The wrapper uses ignored staging sources, excludes hosted link caches, refuses remote URLs/flags, suppresses credentials and verifies network isolation. On macOS, verify actual host listeners and non-loopback reachability rather than VM-side Docker mappings alone. Keep its fail-closed checks enabled; stop the stack with `npm run db:stop`.
- Use `npm run test:connect` for real local Edge Runtime/Auth/Postgres one-text handoff and legacy device regressions. It shares the database lock, stages an explicit function source roster, privately injects generated test configuration, checks runtime bindings and scans the selected JUnit report for credentials. Never substitute mocks for this gate, disable account JWT verification to fix a test, or upload raw runtime/status/env files.
- Use `npm run test:browser:studio` for explicit local/unconfigured Studio checks and `npm run test:browser:studio:auth` for real local signup/confirmation/recovery/cloud isolation/QR checks. Use the wrappers: they serialize database lifecycles and Studio previews, verify local email/network isolation, and suppress credentials. Protected Auth tests use metadata-only canonical JUnit, never HTML or raw test output. Explicit captures are prohibited; the preloaded artifact guard blocks implicit failure-context writes before persistence. CI independently runs `node scripts/secret-redaction.mjs --scan-auth-reports` and uploads only validated XML; encoded/compressed/unexpected artifacts fail closed. Never weaken this boundary to debug a real QR; only allowlisted source filenames/integer assertion lines and pass/fail counts may be reported.
- Add adversarial tests for invalid timing, delayed rendering, duplicate activation, ownership, pairing races/guessing, and revoked credentials.
- Keep keyboard-only, reduced-motion, screen-reader, empty/error/offline, and save-conflict behaviour testable.
- Report exact commands/results and blocked prerequisites. No test bypasses, validator modifications, or invented verification evidence.
