# Oculyr Live

Connect to a verified Studio account, browse saved files and folders, and download one complete text for independent playback. Live remembers revocable read-only access; it does not sign in to the account or save changes to writing.

## Account connection and playback

- Live is optimized for Meta's 600 × 600 display and also works in ordinary laptop/desktop browsers. A centered square is capped at 600 × 600 and bounded by the available viewport; controls are not transform-scaled. The glasses viewport is filled edge to edge. Browser resizing preserves the pending code or received session. Smaller windows have less reading space; 600 × 600 remains the primary layout/readability target.
- Choose **Connect glasses** to display a nine-character code such as `ABC 234 XYZ`. In Studio, choose **Connect glasses**, enter that code, review access and explicitly approve. Keep Live open during approval. The code expires after ten minutes and does not authorize access without account approval and Live's independent proof.
- Approval grants read-only access to all saved files and folders in that account, not unsaved Studio drafts. Pairing and library reads never save writing. There is no account login, camera or QR scanner in Live's current connection flow.
- Live remembers only its revocable glasses credential and minimal device/owner binding. It validates the credential with the server before displaying a restored library; normal reloads need no new pairing code. Ordinary browser storage is accessible to same-origin JavaScript/XSS and is not hardware-protected. Failure to remember is disclosed before continuing for the open app only.
- Root shows root folders and unfiled texts. Opening a folder shows its immediate subfolders and direct texts, not every descendant. Folder/text pagination remains independent; More items is explicit. Current-folder identity and a named Parent folder/Library root destination remain available even for empty locations. Native Back restores retained paginated rows/focus; the explicit parent destination handles ancestry beyond the bounded route-history window.
- Load one complete saved snapshot before playback. Lists, a bounded cache of visited locations, writing and playback state stay in memory, never browser storage or private API caches. Refresh revalidates the current location; unavailable/deleted folders require explicit parent/root recovery instead of silently showing unrelated content. Refresh reads saved changes; it does not upload adjustments.
- Song offers BPM/Manual; Speech offers Manual/Time. Adjusting synchronization keeps your current cue and independent timing presets. Display controls belong to Live and ignore legacy Studio display values.
- Select a project to open it and choose synchronization. No separate start screen is required. **Home** in the header (in **Tools** on narrow displays), the Oculyr logo and **End performance** return to the root library. They stop playback and clear the loaded text and timing/display adjustments while keeping the glasses connected. Reopening an expired project route returns to the library. Settings and Help pause playback and preserve your place.
- **Settings → Disconnect glasses**, or revocation from Studio, stops future authorized library reads and clears local connection/content state. Revocation cannot erase a text already downloaded for offline playback. If offline revocation or storage removal cannot be confirmed, Live reports that limitation.
- Reload/closing loses the performance, not necessarily the remembered connection. No Save default, cloud write-back or private-content persistence exists beyond the explicitly remembered credential.
- Offline playback works after receiving the whole snapshot. The service worker caches only the public shell/assets; cold offline reload cannot restore private content.

See [remembered glasses connection](../../docs/GLASSES-CONNECTION.md) for the authority, storage and endpoint contracts.

## Text fitting and controls

Saved-library playback accepts lines longer than 80 characters without asking for a Studio split. The full current cue steps through supported smaller readable text styles to fit. Previous/next visual previews show up to 80 Unicode code points and an ellipsis; their full text remains available to assistive technology. Only exceptionally large current text that still cannot fit at the minimum readable size receives a visual ellipsis; fitting never shows a blocking error or pauses playback. Full writing remains in the downloaded snapshot, including whitespace. Resize/font changes retry fitting. Existing titles and Toolkit list labels retain their own ellipsis behavior; no saved text is shortened. Separate compatibility `/receive`, guest and transitional sender transport limits are unchanged.

The header keeps Home plus one **Tools** control for Settings, screen-specific Help and light/dark surroundings; the performance menu remains available during playback. Toolkit buttons keep their supported intrinsic size. Tools uses a genuine anchored menu, restores trigger focus on dismissal and lets the Toolkit own its transient Back entry. Settings navigation waits for menu exit, so one Back returns to the originating route rather than a stale popup.

Use Meta's native Neural Band mappings: swipe the thumb along the index finger for directional focus/scroll, tap index to thumb for Select, and tap middle to thumb for system Back. The native shell owns its Home/hide-display behavior. The web app consumes standard browser/Toolkit actions rather than recognizing fingers or defining proprietary pinch events. The cue reader has one Select activation path; left/right changes manual cues, while Back follows browser history.

Live keeps body `touch-action: auto` in the initial HTML stylesheet, deliberately disabling the optional page-wide wearable continuous-drag mode. Glasses timing adjustment uses directional steps and confirmation; ordinary browser mouse/touch dragging remains local to the dial. Meta's host reads the body setting once per page load, so a new input-mode release requires closing old Live instances and cold reopening after the update. Closing/reloading loses an in-memory performance. Browser regressions do not prove the physical finger-classification issue is resolved; retest index–thumb Select, thumb swipe and middle–thumb Back on the glasses.

Source: [Meta input and navigation](https://wearables.developer.meta.com/docs/develop/webapps/build/input-and-navigation/).

Live actions run directly from the Toolkit's single activation callback, rather than depending on its later DOM click. The Home link performs its command once and separately suppresses ordinary router-link navigation; modified clicks retain normal link behavior. No custom finger recognizer or global focus manager is added.

BPM reading shows four compact beat dots derived from the engine's absolute playhead, independent of cue lengths and fractional beats per cue. Pausing freezes the current beat; seeking to the beginning resets it. There is no second metronome timer or external-music synchronization. BPM count-in displays beats (for example 4–3–2–1), not seconds: four beats at 120 BPM still last two seconds. Custom count-in amounts and Time mode's seconds remain unchanged. Initial playback waits until the reader mounts, and leaving before mount preserves a paused performance on return.

Source: [Meta Neural Band gestures](https://www.meta.com/help/ai-glasses/764536076119235/). Browser tests validate standard inputs and focus/history behavior, not the band's physical gesture sensing or calibration.

## Compatibility receiver

The explicit `/receive` route retains the older temporary one-text receiver. Its session code is not an account-glasses pairing code and cannot be used in Studio's current **Connect glasses** dialog. The normal Studio UI no longer starts new one-text sends; unresolved legacy delivery management and backend/shared contracts remain for compatibility.

The compatibility receiver keeps its independent proof and complete downloaded snapshot in memory. End/Home clears that session; reload/closing loses it. It never creates or replaces a remembered account credential. Lost creation/attachment/consume responses are not automatically replayed. This is not the pending guest QR editor/scanner feature; hosted guest retention and guest QR rollout remain separate approvals.

## Launcher icons

The selected artwork is the supplied `Downloads/app-icon-1.png`, matching Oculyr's mint identity. Both original candidates remain unchanged. Derived PNG files are optimized; no image-generation dependency was added.

- Meta fetches `/.well-known/meta-wearables-manifest.json` directly for a root launch such as `https://live.oculyr.app/`. It does not discover its launcher icon from HTML favicon links.
- The v1 manifest names Oculyr Live, uses the existing brand mint and references `/icons/oculyr-meta.png`. That image is a transparent white-alpha eye symbol, not the finished rounded tile; the system owns its tint/material.
- `/manifest.webmanifest` and the 64/192/512 PNG assets supply ordinary browser identity. They do not claim maskable treatment or replace the in-app wordmark.
- `_headers` declares the Meta JSON and standard web-manifest MIME types. Offline caching admits only the six named public launcher files, never handoff responses or private directories.
- GitHub's Live public-build artifact uploads explicitly retain hidden files so `.well-known` survives delivery. Studio uploads and all release gates, credential isolation, pins and stale-main checks remain intact.

Source: [Meta app icons and manifests](https://wearables.developer.meta.com/docs/develop/webapps/build/app-icons/). Local browser decoding/MIME checks are not evidence that a physical glasses launcher displayed the icon. Installation and native refresh behavior remain unverified.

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

The production nested-browsing dependency was activated on 2026-12-24: `20261222000300_glasses_hierarchy_read.sql` is applied and the hierarchy-aware `connect` handler is ACTIVE at version 6. `connect-account` remains unchanged at version 5 with gateway JWT verification enabled. Schema/permissions and public non-authorizing HTTP checks passed; signed-in production hierarchy/playback still requires user confirmation. Future backend migrations/functions remain explicit approvals—a frontend push alone does not activate them.

Cloudflare Pages project: `oculyr-live`; production branch: `main`; output: `apps/live/dist`.

The active GitHub Actions integration in `.github/workflows/quality-checks.yml` publishes pushes to `main`, including merged pull requests, after every required quality check succeeds. Pipeline commit `1283f19` was verified by successful run `47828197796`. Pull requests, other branches and manual workflow dispatch run checks without publishing.

The configured release build validates hosted public configuration with `scripts/live-release-config.mjs`, then creates a same-run, commit-specific artifact. A separate pinned upload job has no checkout/install/build scripts, serializes Live production uploads and rejects stale main commits. Cloudflare credentials are available only to the publishing/settings-check steps, never dependency installation or the app build.

Repository variables `LIVE_SUPABASE_URL`, `LIVE_SUPABASE_PUBLISHABLE_KEY` and `CLOUDFLARE_ACCOUNT_ID` are configured. Publishing reuses the existing `CLOUDFLARE_API_TOKEN` repository secret used by Studio; no interactive OAuth credential was exported. Direct Upload itself does not enable auto-deployment without the committed workflow. Keep the exact backend CORS origins and `public/_headers` CSP synchronized with the approved public hosts/backend; never allow arbitrary preview origins.

The stable Pages URL, https://live.oculyr.app and https://www.live.oculyr.app now pass actual HTTPS browser startup, repeated controlled reloads and offline reloads. No root, Studio or mail DNS record was changed by this repair.

Noto Sans Latin is self-hosted with its SIL license at `public/OFL-NotoSans.txt`. External font/style loading is blocked; the toolkit may still log an expected CSP denial for its fallback request.

## Evidence and limitations

The initial glasses backend was activated on 2026-12-21 with only migration `20261219000100_glasses_library.sql` and Connect function version 5. The signed-in hosted browser test verified code lookup, explicit approval, proof exchange, saved-library listings and remembered reload without another pairing, then confirmed revocation of its test connection. It did not download or play a full text, test browser-process restart persistence, exercise service workers, or use physical glasses.

The separately approved 2026-12-24 hierarchy activation added only the hierarchy-read migration and Connect version 6. Exact SQL/function/index/permission read-back and public CORS/method/auth-denial checks passed without using a production credential or reading private writing. Existing account-function artifact, credentials, Auth and origin settings were unchanged. Use **Refresh library** on an existing connection to confirm the private nested-library flow; this activation does not claim a new signed-in browser, simulator or physical-glasses playback test.

Command-specific local results, historical failures and checkpoint limits are recorded in `../../docs/IMPLEMENTATION.md`. Local browser, simulator and physical-device evidence are distinct; no earlier failure is silently relabeled as passing.

### Stable-host reload repair

Cloudflare Pages redirects `/index.html` to `/`. The old worker precached the followed response and returned its `redirected: true` metadata for a navigation whose redirect mode is `manual`, causing Chromium `ERR_FAILED` on returning visits. A first load, fresh Incognito context or HTTP 200 check alone did not expose this app bug.

The repaired worker creates a non-redirected navigation response while retaining the shell body/status/headers. Cache versioning also includes worker logic, not only asset bytes. Private API requests remain excluded, unrelated caches are preserved, and new workers activate after successful installation without reloading an active performance. Online navigation checks the canonical HTML with the HTTP cache bypassed. Offline navigation uses the installed shell. Use Tools → Reload on the home screen to refresh an open app.

Regression coverage uses real HTTP 308 responses, installed-worker repeat/deep/offline visits and migration from the broken worker. Deployment checks exercise the actual stable/custom hosts, not just a new deployment hostname.

An older installation may serve its cached page once while the browser downloads the new worker. Reopen Live once after that update. No account or Studio data clearing is needed. Reloading or closing ends any in-memory performance.

The separate official performance probe exited nonzero because it treats the blocked external font request as incomplete HTTP. Partial cold measurements exceeded reference targets; startup performance is not certified.

Meta's [camera guide](https://wearables.developer.meta.com/docs/develop/webapps/build/camera-and-mic/) now documents permission-gated capture for eligible devices/apps, but this code-based flow does not depend on it and does not implement scanning. Guest QR generation/scanning remains separate work. Browser validation is not official-simulator or physical-glasses evidence; those runtime checks, certified startup performance and a full production text/playback test remain unverified.

See `../../docs/IMPLEMENTATION.md` for the checkpoint evidence and `../../AGENTS.md` for engineering/security rules.
