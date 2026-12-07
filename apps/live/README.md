# Oculyr Live

Receive one Studio-generated session QR, choose synchronization and perform from a complete in-memory text snapshot. Published at https://oculyr-live.pages.dev (deployment `ad603270`, committed revision `af488ef`).

## Session flow

- Home starts at Receive text, with explicit Start/Stop camera and a local Paste QR fallback. There is no bundled sample library.
- Camera decoding requires HTTPS, camera permission and native QR-capable `BarcodeDetector`. Frames stay local. Unsupported browsers use Paste QR.
- Only the single-use `oculyr-text:1` format is accepted. A successful claim downloads the complete immutable snapshot; no account, library access or continuing credential is issued.
- Song offers BPM/Manual; Speech offers Manual/Time. Independent timing presets and current cue survive session adjustments. Display controls belong to Live and ignore legacy Studio display values.
- Home preserves the session and pauses playback. Settings/help also pause; closing them never silently resumes.
- End session stops playback, cancels pending work and clears received text and timing/display adjustments. Reload/closing loses the session. No Save default, cloud write-back or private-content storage/cache exists.
- Offline playback works after receiving the whole snapshot. The service worker caches only the public shell/assets; cold offline reload cannot restore private content.

Anyone copying a live Studio QR can claim first before expiry/cancellation. Lost claim responses require a new QR; there is no automatic replay. Local End cannot erase copies already held elsewhere.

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

The proposed GitHub Actions integration in `.github/workflows/quality-checks.yml` publishes pushes to `main`, including merged pull requests, after every required quality check succeeds. Commit/push the pipeline changes to activate it. Pull requests, other branches and manual workflow dispatch run checks without publishing.

The configured release build validates hosted public configuration with `scripts/live-release-config.mjs`, then creates a same-run, commit-specific artifact. A separate pinned upload job has no checkout/install/build scripts, serializes Live production uploads and rejects stale main commits. Cloudflare credentials are available only to the publishing/settings-check steps, never dependency installation or the app build.

Repository variables `LIVE_SUPABASE_URL`, `LIVE_SUPABASE_PUBLISHABLE_KEY` and `CLOUDFLARE_ACCOUNT_ID` are configured. Publishing reuses the existing `CLOUDFLARE_API_TOKEN` repository secret used by Studio; no interactive OAuth credential was exported. Direct Upload itself does not enable auto-deployment without the committed workflow. Keep the exact backend CORS origins and `public/_headers` CSP synchronized with the approved public hosts/backend; never allow arbitrary preview origins.

The stable Pages URL works. `live.oculyr.app` and `www.live.oculyr.app` are bound but pending DNS/validation. In Cloudflare DNS, add DNS-only CNAME records named `live` and `www.live`, both targeting `oculyr-live.pages.dev`. Do not change root, Studio or mail records.

Noto Sans Latin is self-hosted with its SIL license at `public/OFL-NotoSans.txt`. External font/style loading is blocked; the toolkit may still log an expected CSP denial for its fallback request.

## Evidence and limitations

Final functional `npm run ci` passed: 352 unit tests, 164 synthetic Live checks, 15 real private Live-session checks, both Studio suites, database/concurrency/HTTP gates, strict checks, lint and both builds. The unchanged official Meta structure validator passed. Deployment HTTP/security-header checks and a synthetic browser receive/play/End smoke passed; no real production text transfer was tested.

The separate official performance probe exited nonzero because it treats the blocked external font request as incomplete HTTP. Partial cold measurements exceeded reference targets; startup performance is not certified.

Meta documents camera access as unsupported inside glasses web apps. This scanner targets supporting phone/desktop browsers; useful camera-free glasses loading needs a separately reviewed flow. Native camera decoding, the official simulator and physical glasses were not tested. Browser viewports/fixtures are not device evidence.

See `../../docs/IMPLEMENTATION.md` for the checkpoint evidence and `../../AGENTS.md` for engineering/security rules.
