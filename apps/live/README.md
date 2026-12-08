# Oculyr Live

Start a temporary session, read its nine-character letters-and-numbers code, receive one complete Studio text and perform from memory. This camera-free source revision is not deployed; the public release remains at https://oculyr-live.pages.dev until the separate Studio Save and send checkpoint and approved backend cutover are ready.

## Session flow

- Live is optimized for Meta's 600 × 600 display and also works in ordinary laptop/desktop browsers. A centered square is capped at 600 × 600 and bounded by the available viewport; controls are not transform-scaled. The glasses viewport is filled edge to edge. Browser resizing preserves the pending code or received session. Smaller windows have less reading space; 600 × 600 remains the primary layout/readability target.
- Start session creates one ten-minute request and displays a code such as `ABC 234 XYZ`, plus its expiry time. No camera, pasted payload or Live account login is needed.
- The intended sender enters that code on the text's Studio page and chooses Save and send. **That Studio frontend is the next checkpoint, not implemented here.** This checkpoint verifies the same authenticated lookup/attachment through real local sender fixtures.
- The code routes an attachment, not a download. Live keeps a separate 256-bit proof in memory and consumes exactly one complete saved-version snapshot. Waiting polls only while active/visible; receipt stops polling and needs no continuing connection.
- Song offers BPM/Manual; Speech offers Manual/Time. Independent timing presets and current cue survive session adjustments. Display controls belong to Live and ignore legacy Studio display values.
- Home/Exit/End session and Back to the start screen end a loaded session. Settings/help pause without discarding text; closing them never silently resumes playback.
- End session stops playback, cancels pending work and clears received text and timing/display adjustments. Reload/closing loses the session. No Save default, cloud write-back or private-content storage/cache exists.
- Offline playback works after receiving the whole snapshot. The service worker caches only the public shell/assets; cold offline reload cannot restore private content.

Share the routing code only with your intended sender: someone knowing it could attempt to send their own text first, but cannot download without the receiver proof. Lost creation/attachment/consume responses are never automatically replayed. Interrupted consumption requires a fresh session. Local End clears its proof/text immediately and attempts cancellation once; unreachable requests expire server-side. It cannot recall copies already held elsewhere.

## Development and verification

Run commands from the repository root with the existing npm lockfile:

- `npm ci`
- `npm run dev:live`
- `npm run build:live`
- `npm run lint`
- `npm run ci` — complete accumulated gate; requires Docker, Deno and Playwright Chromium.
- `npm run test:browser:live` — fixed-loopback synthetic UI checks, using non-authorizing fixtures only.
- `npm run test:browser:live:session` — real isolated local Auth/Edge/Postgres private-session checks. Uses preview port 4177 and protected metadata-only XML; never enable screenshots, traces, videos or raw error-context reports.
- `node scripts/secret-redaction.mjs --scan-live-session-reports` — independently validate protected report artifacts.

Copy `.env.example` to an ignored local environment file and supply only the public Supabase URL/publishable key. Never put service credentials in `VITE_*`. Missing configuration is an explicit unavailable state, not a sample fallback. Keep private sessions out of the capture-enabled synthetic suite.

No persistent local preview is left running. After a build, start one with `npm run preview -w apps/live -- --host 127.0.0.1 --port 4173 --strictPort`.

## Deployment

Cloudflare Pages project: `oculyr-live`; production branch: `main`; output: `apps/live/dist`.

The active GitHub Actions integration in `.github/workflows/quality-checks.yml` publishes pushes to `main`, including merged pull requests, after every required quality check succeeds. Pipeline commit `1283f19` was verified by successful run `47828197796`. Pull requests, other branches and manual workflow dispatch run checks without publishing.

The configured release build validates hosted public configuration with `scripts/live-release-config.mjs`, then creates a same-run, commit-specific artifact. A separate pinned upload job has no checkout/install/build scripts, serializes Live production uploads and rejects stale main commits. Cloudflare credentials are available only to the publishing/settings-check steps, never dependency installation or the app build.

Repository variables `LIVE_SUPABASE_URL`, `LIVE_SUPABASE_PUBLISHABLE_KEY` and `CLOUDFLARE_ACCOUNT_ID` are configured. Publishing reuses the existing `CLOUDFLARE_API_TOKEN` repository secret used by Studio; no interactive OAuth credential was exported. Direct Upload itself does not enable auto-deployment without the committed workflow. Keep the exact backend CORS origins and `public/_headers` CSP synchronized with the approved public hosts/backend; never allow arbitrary preview origins.

The stable Pages URL, https://live.oculyr.app and https://www.live.oculyr.app now pass actual HTTPS browser startup, repeated controlled reloads and offline reloads. No root, Studio or mail DNS record was changed by this repair.

Noto Sans Latin is self-hosted with its SIL license at `public/OFL-NotoSans.txt`. External font/style loading is blocked; the toolkit may still log an expected CSP denial for its fallback request.

## Evidence and limitations

The reload repair obtained a full `npm run ci` pass: 354 unit tests, 168 synthetic Live checks, 15 real private Live-session checks, both Studio suites, database/concurrency/HTTP gates, strict checks, lint and both builds. The unchanged official Meta structure validator passed. A subsequent browser run after strengthening worker-activation assertions passed the new regressions but reproduced the previously recorded timing-input flake (167/168); do not call that follow-up run all-green. No real production text transfer was tested.

### Stable-host reload repair

Cloudflare Pages redirects `/index.html` to `/`. The old worker precached the followed response and returned its `redirected: true` metadata for a navigation whose redirect mode is `manual`, causing Chromium `ERR_FAILED` on returning visits. A first load, fresh Incognito context or HTTP 200 check alone did not expose this app bug.

The repaired worker creates a non-redirected navigation response while retaining the shell body/status/headers. Cache versioning also includes worker logic, not only asset bytes. Private API requests remain excluded, unrelated caches are preserved, and updates never force activation or reload an active performance.

Regression coverage uses real HTTP 308 responses, installed-worker repeat/deep/offline visits and migration from the broken worker. Deployment checks exercise the actual stable/custom hosts, not just a new deployment hostname.

An already-open tab can keep the old worker alive. Close all Live tabs/windows and reopen after the browser downloads the update; no account-wide or Studio-data clearing is needed. A background worker update may require one extra close/reopen for an already broken installation. Reload/closing ends any in-memory Live session.

The separate official performance probe exited nonzero because it treats the blocked external font request as incomplete HTTP. Partial cold measurements exceeded reference targets; startup performance is not certified.

Meta's current guide still lists camera access as unsupported; this implementation removes that dependency. Its 600 × 600 browser validation is not official-simulator or physical-glasses evidence. Those runtime checks, certified startup performance and the final production text transfer remain unverified.

See `../../docs/IMPLEMENTATION.md` for the checkpoint evidence and `../../AGENTS.md` for engineering/security rules.
