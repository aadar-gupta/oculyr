# Oculyr implementation and acceptance plan

## Product and delivery contract

**Oculyr — In sight. In sync.**

Oculyr Studio owns saved texts/settings; Oculyr Live displays one received performance snapshot on Meta Ray-Ban Display; Oculyr Sync provides deterministic timing; Oculyr Connect provides a temporary, single-use text handoff. Permanent device pairing/library synchronization is superseded by the user's session-only direction.

The master project specification is the product requirement. This document maps it to reviewable milestones, not an assertion that the product exists yet. No native companion app is required. Future mobile scope is in [MOBILE.md](MOBILE.md).

After **every checkpoint**, stop so the user can commit. Wait for explicit continuation. Never combine Studio and Live frontend implementation in one checkpoint. Do not automatically commit or push. Larger milestones can be divided further; do not skip acceptance criteria to fit a checkpoint.

## Baseline

At inspection, both frontend workspaces are Vite React/TypeScript starters. Studio has React Router and Lucide installed; both have Supabase JS. The root has npm workspaces, Vitest, and the Supabase CLI. Shared packages, Tailwind, real product screens, backend migrations, browser tests, and CI are not yet implemented.

Keep the existing npm toolchain. Shared packages use strict TypeScript, explicit exports, and ESM-compatible consumption. The two apps remain independently buildable from the repository root.

### Current progress

QR1 was committed/pushed as `06beb5e`. QR2 now implements Studio's actual Generate session QR editor entry and Settings panel: acknowledged saved-text review, local canvas QR rendering, ten-minute expiry, Hide/Show, explicit status/cancellation and uncertain-issuance reconciliation. It replaces the receiver-code sender and its unused Studio scanner. Live remains unchanged; its square scanner/player/End session is a separate checkpoint. Strict types/lint, 314 units, both builds, 40 local Studio checks, 38 real Auth/cloud/QR checks, 389 SQL assertions, 22 races and real HTTP gates pass. Full `npm run ci` is **not green**: two attempts stopped on the existing Live active-BPM/time adjustment test; an isolated committed `06beb5e` baseline reproduced it (one failure/one pass). No Live source/test was changed or assertion weakened. Protected QR tests now prevent rich/implicit captures and emit only structurally allowlisted metadata XML. Stop for Studio review with this CI limitation explicit. No hosted deployment, new remote CI verification, simulator or hardware evidence.

## Architecture and boundaries

Current Studio scope: open directly to the text library and keep track creation, viewing/editing, folders, favourites and workspace/account settings. Dashboard and setlists are removed, not hidden or deferred features. Legacy setlist storage is discarded through the conflict-aware local save path while texts, cues and document metadata are preserved. Earlier checkpoint evidence records historical behavior only.

Studio shell refinement 5d removes the left panel entirely. One full-width application shell keeps client-side library/editor/settings routes, with the branded library link at the top left and New text, theme toggle and an accessible icon-only Settings cog at the top right. Local-only save/sync limitations remain visible in the header.

Studio refinement 5e supersedes 5d's header status: remove routine save/local-sync text from the top bar while retaining visible error/recovery alerts and local-storage limitations in Settings. Editing uses one always-visible multiline text area. Every newline splits automatically; blank/trailing lines remain pauses, clearing the document leaves zero cues, and normal text editing replaces cue-row add/delete/reorder controls. Optional per-line timing is collapsed by default.

- `apps/studio`: responsive library/editor/settings, verified accounts, saved text/settings and explicit one-text session sending/review/pending cancellation. Device management has been removed from this frontend.
- `apps/live`: official Meta UI Toolkit, focus-driven session timing/playback and complete-text readiness. The separate Live-only checkpoint receives one snapshot, operates independently in memory and adds explicit End session. Never integrate the legacy owner-wide device transport.
- `packages/shared-types`: validated entities/contracts, mode-specific presets, bounds/selectors, display preferences, and centralized Oculyr identity/palette.
- `packages/sync`: pure timeline generation, playback state transitions, tap measurement, injected clock. No browser or backend coupling.
- `packages/api-client`: typed repository/transport contracts, validated responses, error/cancellation semantics, separate user and device authorization adapters.
- `supabase`: SQL migrations, RLS, transactional reorder/save operations, profile bootstrap, Edge Functions, security tests.
- `docs`: implementation evidence, architecture, test procedures, deployment, mobile roadmap.

Local adapters enable early UI work and must be explicitly labeled. Replace them with authorized persistence later; do not silently fall back to demo data on backend errors.

## Verified Meta sources

Reviewed on 2026-12-06:

- [Requested Meta introduction](https://developers.meta.com/wearables/web-apps/).
- [Current setup documentation](https://wearables.developer.meta.com/docs/develop/webapps).
- [Build overview](https://wearables.developer.meta.com/docs/develop/webapps/build/overview/).
- [Display/layout](https://wearables.developer.meta.com/docs/develop/webapps/build/display-and-layout/).
- [Input/navigation](https://wearables.developer.meta.com/docs/develop/webapps/build/input-and-navigation/).
- [Storage/offline](https://wearables.developer.meta.com/docs/develop/webapps/build/storage-and-offline-support/).
- [Testing and simulator](https://wearables.developer.meta.com/docs/develop/webapps/test/).
- `~/Developer/reference/meta-wearables-webapp`, revision `1fd6a9f52fbda20ce065f47b7144f019807abc00`: README and AGENTS guidance.
- `~/Developer/reference/meta-ray-ban-display-ui-toolkit-web`, revision `61e20dcbcd9435d585fa99a5c56c603acbc71988`: README, manifest, and `llm-skills/wearables-ui-toolkit-web/SKILL.md`.

The public Meta documentation MCP is not connected in this session; official pages and local references were used instead. Recheck current guidance at implementation time, especially when runtime or toolkit versions change.

Camera capability was rechecked on 2026-12-07 against the official [web-app build capability guide](https://wearables.developer.meta.com/docs/develop/webapps/build/), which explicitly lists camera access as unsupported on glasses. Native app-install QR recognition is not camera access inside a web app. After this was explained, the user selected Studio-generated QR → Live scans for supporting phone/desktop browsers, with a local payload-paste fallback. Useful camera-free glasses loading requires separately reviewed UX; no speculative camera SDK or hardware claim is permitted.

### Confirmed constraints

- Standard arrow-key events drive spatial focus; Enter/select activates the focused control. Use a single semantic click path, not invented pinch events.
- The toolkit provides focus, materials, typography, and application services through public npm packages. Read task-specific toolkit guidance before authoring Live UI.
- The display is additive: black adds no light and is not an opaque visual shield. Use the toolkit window-background token and test varied surroundings.
- Validate at 600 × 600; do not hardcode a 600-pixel application canvas.
- Back traverses browser history, then reaches the native boundary. The runtime limits `pushState` history to five total entries; use a shallow flow and replace transient wizard state.
- Continuous pointer drag is optional and requires initial page-level opt-in. Discrete focus/select must work without it.
- Web Storage supports small string state but can fail or disappear. Service Workers and Cache Storage can support an offline shell after successful online installation and activation.
- Actual request outcomes, not `navigator.onLine` alone, determine service availability.
- Reference targets include a 30 Hz panel, fewer than 15 initial requests, and under 300 KB first-load transfer. These are targets, not measured Oculyr device results.
- Public HTTPS is required for glasses loading. Cloudflare Pages is a supported hosting option; deploying still requires explicit approval.

### Unknowns and release gates

No physical glasses or official simulator extension have been exercised. Display suspension, background clock continuity, storage quotas, device token persistence, actual drag behaviour, long-session battery use, and readable type sizes require runtime/device validation. Do not claim wake-lock or continuous background playback support.

Initial safety policy: pause performance when visibility is lost, suspend rendering/polling, and require an explicit resume after return. Reconcile using monotonic timestamps while active; never imply that a suspended page continued reliably. Confirm this policy in lifecycle tests before release.

The new session-only flow issues no continuing device credential. Its proof and received text stay in memory, and reload/closing loses the session. Never persist private session material in ordinary Web Storage or caches. Legacy device clients remain memory-only solely for transitional compatibility, not as a reason to expand the new product scope.

The official simulator is a separate Chrome extension. A Playwright 600 × 600 viewport does not count as using it. Physical testing requires approved HTTPS hosting, the Meta AI app/runtime prerequisites, and available hardware.

## Playback behaviour contract

- BPM 1–300 inclusive; default 120; default 4 beats per cue; duration = `60000 / bpm * beats`. Beat overrides may be fractional and must be finite and positive.
- Time values are milliseconds internally. Standard selector order is 1–59 seconds, then 1–10 minutes (no duplicated 60-second entry). Centralize the 600,000 ms maximum.
- Proposed custom-time minimum is 1,000 ms, consistent with the standard selector; decimal seconds at or above that minimum remain valid. Treat changing this product assumption as an explicit decision.
- Keep separate presets for each mode, including countdown/start-offset choices. Selecting another mode must not discard existing values.
- Use absolute cue start/end timestamps and binary search or equivalent deterministic lookup. Reconcile after delayed frames without accumulating interval drift.
- Explicitly define empty-script, end, restart, seek, pause, resume, countdown, and offset semantics in package APIs/tests. Offsets are nonnegative playback positions into the generated timeline; countdown occurs before the offset position begins.
- A manual transition never advances a cue because time passed. Switching modes preserves the current cue; document whether fractional cue progress is preserved or reset.
- Tap input uses an injected monotonic clock, up to eight recent valid intervals, at least four accepted taps, arithmetic interval mean, and an interval-variation stability measure. BPM = `60000 / meanIntervalMs`.
- Reject duplicate/non-monotonic/impossible intervals without corrupting valid history. BPM inactivity must allow 60-second intervals; time inactivity must allow 600-second intervals plus tolerance. Thresholds and duplicate tolerance must be named/tested constants.
- Boundary measurements remain visibly out of range until corrected or explicitly accepted at a displayed boundary; no hidden clamping.
- A single select advances manual mode or pauses/resumes automatic mode. Provide documented directional/focused commands for previous/next/restart and emergency manual switch without hijacking system gestures.
- Download full selected scripts before performance; preview and playback use the same engine.

## Milestones and commit checkpoints

### 0 — Engineering preparation

Deliver `AGENTS.md`, this plan, and the future mobile guide. Record inspected source revisions, known constraints, baseline checks, and unsupported claims.

Acceptance: no app-source changes, no credentials copied, baseline builds/lint pass, clear separate Studio/Live checkpoints.

Suggested commit: `docs: establish Oculyr engineering rules and implementation roadmap`

### 1 — Shared contracts and Oculyr Sync

Implement `@oculyr/shared-types` and `@oculyr/sync` with runtime validation, reusable limits/branding, selector ordering, mode presets, timeline generation, playback state machine, injected clock, and tap measurement. Define immutable snapshots and subscriptions without UI/network dependencies.

Acceptance: strict package/test typechecks and both app builds pass; malformed numeric inputs are rejected; fractional beats/decimal durations are preserved; independent presets, overrides, countdown/offset, seek, delayed rendering, mode switches, and terminal states have explicit contracts. Per the user's follow-up, include real regression tests and push/PR CI now rather than waiting for later milestones.

Suggested commit: `feat(sync): add shared contracts and deterministic playback engine`

### 2 — Playback engine regression suite

The initial suite and runnable root commands have been brought forward into checkpoint 1. This checkpoint reviews coverage and adds any missing adversarial cases before Live implementation. Cover boundaries, selector ordering, decimal durations, tap mean/window/stability/resets, invalid taps, per-cue overrides, exact boundary progression, drift, pause/resume, seeks, mode switching, empty/end cases, countdown and offsets.

Acceptance: `npm test` executes real tests and fails for regressions; package typechecks, app lint, and both production builds pass.

Suggested commit: `test(sync): cover timing boundaries and playback transitions`

### 3 — Live local prototype

Change Live only, plus necessary shared contracts/docs. Install public Meta UI packages without checkout aliases. Build shallow Home/script/setup/start-confirmation/performance routes with clearly labeled samples, manual/automatic playback, three cue layouts, accessible global Settings, progress/counters, wrapping, and completion/restart flow. Preserve the actual Oculyr logo-with-text throughout. User refinements: Start opens a count-in toggle before Begin; manual controls are Previous, Skip (two cues), Next (one cue), Restart and Exit; automatic controls are only Pause/Resume, Restart and Exit. Exit returns directly Home, not to setup.

Acceptance: toolkit structure checks, typecheck/build/lint, browser directional/select/focus tests at 600 × 600 and desktop resizing; one activation produces one action. All performance actions remain reachable, system Back is preserved, no per-cue networking. Report official simulator/hardware checks separately.

Suggested commit: `feat(live): add local wearable performance prototype`

### 4 — Live timing and lifecycle

Implement bounded horizontal BPM/time selectors, discrete fallback, tap-to-sync, counts/stability/reset/confirm/fine-tuning, countdown/start offset, and current-session versus saved-default actions through a local repository. Add cache/storage failure handling and visibility-safe resource cleanup.

Route contract: setup keeps mode choices and gains a Timing destination for automatic modes. `/scripts/:id/timing` uses a Page, one ScrollView and a sibling bottom action rail. Dial, tap and confirmation are local screen states, not extra history entries. The public toolkit IsolatedControl owns horizontal adjustment; a single select enters confirmation. Numeric InputTextView fields provide exact decimal values, fractional beats and start offsets. The confirmation rail separates Use once from Save default. Tap measurement uses the existing Sync engine, with one Tap button, a four-tap requirement, visible stability/range feedback, reset and manual fine-tuning.

Persistence contract: saved defaults are validated, versioned local-only sample presets, not credentials or cloud records. Per-mode overrides remain independent. Use once survives setup/start navigation for the current performance and is discarded on Exit; Save default persists only after a successful storage write. Missing, malformed, denied or full storage produces recoverable feedback without deleting unrelated origin data.

Offline contract: a build-generated, content-versioned service worker precaches only the public Live shell/assets. No private API responses or credentials are cached. First online installation and activation are required; normal worker waiting prevents mid-performance updates. Cleanup is restricted to Oculyr's cache prefix. Cold offline loading and storage/cache failure cases require browser regressions, while real device suspension/eviction behaviour remains unverified.

Acceptance: 1/300 BPM and 1/600-second selector edges do not wrap; fractional/custom presets are not silently snapped; four-tap confirmation and eight-interval window work; mode defaults survive switches. Test hidden/resume, delayed frames, storage exceptions, missing cache and offline shell where available. Durable credential storage is not implied.

Suggested commit: `feat(live): add timing selectors tap sync and lifecycle safeguards`

### 5 — Studio library and editing

Studio-only checkpoint, split further if needed. Add Tailwind, React Router screens, centralized brand tokens, dark/light themes, search/favourites and a folder-based text library. Editor supports multiline paste preserving blank cues, cue CRUD/rename/duplicate/delete confirmation, drag reorder with keyboard alternatives, line numbers, per-cue timing, independently saved mode presets, tap tools, autosave status/recovery, and engine-backed preview. Use an explicitly local persistence adapter until checkpoint 7.

Implementation contract: routes are Library, document editor and Settings. The local workspace explicitly identifies original sample content and never claims authentication, cloud synchronization or device pairing. Studio consumes shared types/Sync rather than importing Live source or its UI toolkit. Tailwind is integrated through the Vite plugin; reusable theme tokens and the original Oculyr artwork provide dark/light responsive branding.

Data contract: validate every stored workspace and mutation, maintain cue/item IDs through reordering, preserve blank imported lines and keep mode presets independent. Use a versioned local-only storage key, a debounced latest-state autosave queue, and compare the last-read storage snapshot before saving. Where supported, Web Locks serialize cooperating tabs; unsupported browsers retain best-effort optimistic conflict detection. Quota/denial errors retain unsaved memory state and support backup export/retry. Corrupt existing data is not overwritten with samples; the user explicitly chooses a temporary workspace or reload.

Content classification: Studio offers Song and Speech with music-note/speech-bubble icons; cards display the type and library filtering combines it with search, folders and favourites. Both applications consume validated `textType: 'song' | 'speech'` from shared Script. Missing legacy types default to Speech; explicitly invalid values block loading. New Studio documents default to Speech/Manual. Songs expose BPM/Manual and beat overrides; speeches expose Manual/Time and duration overrides. Invalid legacy/default selections normalize to the first permitted mode without dropping any cues, overrides or independent presets. Loading alone does not overwrite stored JSON; the next user mutation/autosave persists normalized data. Carry classification into the future backend schema and transport contract at checkpoint 6.

Validation contract: unit-test model/order/preset/persistence/conflict behavior; add a separate named Studio Playwright CI job covering document CRUD, paste/blank cues, reordering alternatives, folders, autosave/reload/failure, preview, keyboard-only use, themes, mobile layout and accessibility. Run the existing full Live suite unchanged. Authentication/backend security remain later milestones, not simulated successes.

Acceptance: responsive and keyboard-only flows work; autosave has dirty/saving/saved/error states and prevents stale writes overwriting newer edits. Ordering survives reload, destructive actions confirm, long/empty scripts work, unavailable connected-device functionality is labeled rather than faked. Tests/builds/lint pass.

Suggested commit: `feat(studio): add dashboard library and cue editor`

### 5a — Live content types

Live-only frontend checkpoint with necessary shared contracts. Song uses a music note and offers BPM then Manual; Speech uses a speech bubble and offers Manual then Time. Guard deep links and stale saved modes, keep independent presets intact, and preserve the current cue when adjusting allowed methods. Validate and stop for the user's commit.

### 5b — Studio content-type alignment

After Live was committed/pushed as `af5e01a`, Studio wording, icons and type-specific editing/preview choices were aligned with Song (BPM/Manual) and Speech (Manual/Time). Existing combined Speech / text records remain Speech without discarding content or inactive presets. Timed Text is not part of this checkpoint. Validated locally; stop for a separate Studio commit before proceeding to backend work.

### 6 — Supabase schema and security

Create migrations for `profiles`, `scripts`, `script_lines`, `folders`, `devices`, `pairing_requests`, and `user_preferences`. Include required script fields, all mode presets, timestamps, display preferences, recent-performance metadata, positive/finite timing constraints, ordering uniqueness, indexes, and appropriate cascades. Define owner-consistent foreign keys and atomic script/reorder persistence.

Acceptance: clean local migration/reset succeeds; RLS positive and negative tests use two unrelated users. Test cross-owner line/folder references, revoked/anonymous access, ordering transactions, update timestamps, cascades and profile bootstrap. Pairing proof/hash columns cannot be selected by ordinary users. Local Docker/Supabase availability is required; blocked database tests block backend completion.

Suggested commit: `feat(db): add Oculyr schema ownership constraints and RLS`

### 7 — Studio authentication and cloud persistence

Studio only: registration/login/logout, verification-pending handling, recovery/reset routes, account settings, protected routes, and Supabase repository adapter. Keep public config separate from server secrets. Add stale-write/version handling and remote error recovery.

Acceptance: verify email callback and recovery flows against local Supabase; expired/invalid sessions cannot read data; logout clears private UI/cache; independent presets and reordered content round-trip; no service key enters bundles. Tests/builds/lint pass.

Suggested commit: `feat(studio): add Supabase authentication and persistent library`

### 8 — Connect backend and shared client

Implement anonymous pairing initiation with high-entropy device proof and expiring human code, authenticated user approval, credential exchange, owner-scoped wearable endpoints, naming/last-seen/revocation, and `@oculyr/api-client` device transport.

Proposed initial policy: cryptographic 256-bit device credentials/proof, 8-character unambiguous pairing code, 10-minute expiry, bounded polling with backoff and persistent per-source/code/device rate limits. Finalize exact limits with abuse tests; short codes alone are not credentials.

Acceptance: hash credentials at rest, enforce origin/body limits, check credential/device status on every protected request, rotate/exchange atomically once, and never return a service key. Test expiration, guessing/rate limits, approval and exchange races, replay, wrong claimant, unrelated user, forged owner IDs, revocation, redacted logs, and retry behaviour. Edge Functions tests must include real authorization, not only mocks.

Suggested commit: `feat(connect): add secure pairing and authorized device endpoints`

### 9 — Studio Connect management

Studio only: enter/approve code, device names, connected/last-seen status, revoke/remove confirmation, expiration/errors and rate-limit feedback.

Acceptance: signed-out and cross-user approval is denied, consumed/expired codes cannot be reused, revocation is visible and persists; tests/builds/lint pass.

Suggested commit: `feat(studio): add Connect approval and device management`

### 10 — One-text sessions and corrected Studio-issued QR direction

Approved product direction: decouple Studio and Live except for an explicit one-text handoff. Studio selects a saved text and settings; Live receives a complete immutable snapshot, then uses session-local BPM scrolling/tap, duration or Manual controls under the existing Song/Speech policy. No whole-library access, persistent device relationship, automatic refresh or cloud Save default. End session stops playback and clears the received text, transient adjustments and pending work; merely closing help/timing is not a destructive end.

The original receiver-first checkpoints were:
- **10a — Backend/shared handoff:** ten-minute proof/code requests, owner/version-checked snapshot attachment, atomic one-time consume/cancel, quotas, private storage and safe clients. Implemented and committed/pushed as `c88384d`.
- **10b — Studio send:** device management replaced with acknowledged saved-text selection/review, QR/code input, editor entry point, pending cancellation, unknown-outcome receipts and account cleanup. Implemented and locally verified; stop for review/commit.
- **10c — Live session player:** not implemented. Its camera/QR direction was resolved explicitly by the user before source changes, leading to the Studio-issued QR stages below.
- **10d — Legacy retirement:** remove superseded device routes/client surface/storage only after the replacement works end to end. Preserve or relocate snapshot/Auth/crypto helpers still used by handoff. Hosted cleanup requires its own reviewed approval, never an implicit reset.

Acceptance: real local ownership, saved-version mismatch, expiry, cancellation, competing consume and replay-denial checks; no continuing credential issued. Frontend integration must prove settings preservation, no cue/network dependency during playback, no private persistence and actual End session engine/content cleanup. Studio can cancel an undelivered handoff but cannot erase a snapshot already delivered to an offline reader.

Suggested 10a commit: `feat(connect): add single-use one-text session handoffs`

The user committed receiver-first Studio 10b as `a91a8b2`, then approved the corrected plan: Studio selects a saved text → Generate session QR → Live scans/claims that snapshot → timing adjustments remain local → End session clears it. There is no Studio QR generator yet; the current code-entry screen is not that feature.

Deliver the replacement as separate checkpoints:
- **QR1 — Studio-issued offer backend/shared foundation:** new bearer-QR grant, immutable snapshot issuance, atomic claim, owner metadata/status/cancel, capacity/quotas, private memory and real security tests. Committed/pushed as `06beb5e`.
- **QR2 — Studio Generate session QR:** implemented local canvas rendering from editor/Settings after acknowledged saved-version review, expiry, Hide/Show, explicit status/Cancel and the bearer-copying warning. Replaces code entry. Protected reports/captures fail closed, including encoded/compressed artifacts and implicit Playwright failure context. Studio checks pass; accumulated CI has the separately reproduced baseline Live blocker recorded below.
- **QR3 — Live default scanner/player:** square camera scanner in supporting browsers, local-payload fallback, strict new-format validation, one-time complete snapshot claim, existing session-local controls and End session. Camera access remains unsupported in glasses web apps; do not claim otherwise.
- **QR4 — Retire obsolete paths:** remove superseded receiver-first/device code only after the new issuer/scanner flow is verified end to end, preserving shared helpers and requiring separate hosted approval.

Suggested QR1 commit: `feat(connect): add Studio-issued single-use QR offers`

### 11 — Production build and deployment preparation

Repository configuration: environment examples without secrets, comprehensive ignore rules, extensions to the existing GitHub Actions pipeline, security headers, SPA routing, and Cloudflare Pages instructions. Root build commands: Studio `npm run build:studio` → `apps/studio/dist`; Live `npm run build:live` → `apps/live/dist`. Proposed domains `app.oculyr.com` and `live.oculyr.com` are unregistered placeholders until confirmed.

Acceptance: CI uses the root lockfile and runs accumulated checks; both root-triggered builds and direct route loads work; CORS/CSP/callback URLs are documented; security headers allow required toolkit/runtime behaviour. Do separate Studio and Live frontend configuration sub-checkpoints if app files need changes. No Pages projects, domains or external deployments are created.

Suggested commit: `chore: prepare CI and Cloudflare Pages deployment configuration`

### 12 — Studio browser integration coverage

Studio-only Playwright tests: auth lifecycle, library/editor, autosave failures, mode settings, one-text sending/pending cancellation, keyboard alternatives, accessibility, responsive themes. Preserve transitional device regressions until their feature is explicitly replaced. Use isolated local users and deterministic fixtures.

Acceptance: browsers and backend prerequisites are present; tests run, not merely compile. Cross-user and anonymous requests fail; no production credentials are used; full regression/build checks pass.

Suggested commit: `test(studio): cover authenticated editing and device management`

### 13 — Live browser and simulator validation

Live-only Playwright tests: focus/select, dial limits, tap measurement, countdown, playback modes/layouts, duplicate activation, hidden/resume, long text, error/offline recovery, one-text receive/cancellation and End session. Document and execute the official extension procedure when available.

Acceptance: use production builds; verify no clipped focus/required controls and no cue fetches during performance. Record simulator version/scenes/results if actually run, otherwise leave its validation blocked. Automated browser emulation must not be relabeled simulator or hardware evidence.

Suggested commit: `test(live): cover wearable navigation timing and offline flows`

### 14 — Documentation and release readiness

Complete architecture, local setup, environment, security/pairing protocol, API, testing and Cloudflare deployment guides. Supply physical hardware checklist covering bright/dark surroundings, Neural Band and fallback input, long scripts, suspension, offline/eviction, battery, updates, unpair/revoke and system exit.

Acceptance: clean-install instructions are verified, all automated checks pass or are explicitly blocked, simulator/hardware evidence is distinguished, remaining product/security limitations are visible, and no unsupported device claims are made. Physical acceptance remains a release blocker if hardware is unavailable.

Suggested commit: `docs: complete deployment security and hardware validation guides`

## Post-deployment v2 — Timed Text (deferred)

After the initial deployment is explicitly approved and completed, design a separate **Timed Text** type with a **timer** icon. Support importing `.srt` files or manually assigning/editing timestamps, then display cues from those timestamps rather than BPM or a uniform per-cue duration.

Define validated start/end timestamps, gaps/overlaps, offsets, seeking, pause/resume, malformed imports, and storage/transport migration before implementation. Reuse the absolute-time clock architecture. Add unit/browser/accessibility regressions and keep Studio and Live in separate implementation/commit checkpoints.

This is roadmap-only. No Timed Text option, timer icon, SRT parser, timestamp editor or timestamp-playback mode is implemented in the MVP.

## Post-deployment v2 — Wearable text composition (deferred)

New wearable text-entry workflows are deferred to v2. Neural Band handwriting/system composition and the glasses system composer, where available, should use semantic text fields with explicit wearer focus and activation, not a custom keyboard, handwriting recognizer or invented composer SDK.

Handle committed `input`/`change` values, not per-character key events. Define validation, cancellation without losing the existing value, unavailable/limited composer feedback, interrupted-session recovery and a Studio-based fallback before implementation. Programmatic focus alone must not open composition. Verify the real handwriting/composer experience, supported characters and cancellation on hardware before claiming support.

Existing optional Advanced numeric fields are unchanged and may use the host's existing composer behavior; they are not a new v2 text-entry implementation or a hardware-verified feature. Basic timing remains usable with direction/select, step buttons and optional drag without requiring text composition.

## Studio authentication and cloud-mode contract

Checkpoint 7 adds email/password signup and sign-in, email-confirmation pending/resend, PKCE callback processing, forgotten-password/recovery, account settings and logout. Callback codes are exchanged once per mounted flow and removed from the address bar; invalid/replayed/missing-verifier links show fixed recovery feedback. Navigation destinations are restricted to approved same-origin routes.

Configured builds use protected account routes, with an explicitly separate browser-local workspace choice. Builds with no public configuration remain local with a configuration notice. Invalid configuration blocks the account flow, and cloud failures never silently load sample data. Existing local writing remains under the unchanged version-1 storage key; legacy setlist fields are safely removed on load; no automatic upload/merge/import or backup restore UI was added. Cloud accounts load actual account records and start empty when new.

`apps/studio/.env.example` contains placeholders for `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Configure only these public values in an ignored app `.env.local` or the build environment. Privileged keys/passwords and malformed URLs/keys are rejected. The committed base schema and transaction migrations are now applied to hosted project `oculyr`; hosted application errors must still never substitute local samples. Production Auth/email/redirect settings and frontend connection remain separate integration/verification steps. Further hosted migrations and callback/provider configuration changes require separate approval.

The user-data portion of `@oculyr/api-client` supplies strict SQL/domain mapping, UUID/ownership validation, native JSON field types, deterministic pagination and bounded parent-version rechecks. Studio now uses only the narrow handoff account client for session sending, with captured owner/generation verified-token transport and no Live account API grant. Account loading has an explicit 100,000-row collection ceiling rather than silent truncation. The 1,201-cue browser regression verifies complete content before preview and handoff.

Cloud content is held in memory only. Per-record save queues serialize/coalesce edits, retain edits made during requests, and distinguish acknowledged database versions from optimistic local revisions. Stale saves freeze automatic overwrite with export/reload feedback; transport failures keep pending edits for retry. Lost-success creates/retries are resolved by UUID and matching content, not duplicate IDs or forced version updates. Folder/profile/preferences operations use only their allowed columns; obsolete collection tables are never fetched.

The SDK manages a namespaced Studio account session/verifier using fallible Web Storage, with per-key memory fallback and visible error feedback. This is ordinary browser bearer-session persistence, vulnerable to same-origin JavaScript/XSS; it is not an HttpOnly-cookie or wearable credential-storage guarantee. When storage cannot persist a PKCE verifier, a full-page callback may require storage to be enabled and a fresh link. Cloud documents are never copied into the browser-local workspace key.

Data clients obtain only the last server-verified token for their captured owner/generation. Refreshing or switching the mutable SDK session cannot silently send an old account's writing under a new account's token. Logout/account invalidation cancels requests, clears private workspace/profile/preferences and ignores late responses. Deliberate logout/switching with pending cloud edits offers export/cancel/discard; external logout or invalid sessions remove private UI immediately. Logout does not retroactively invalidate already-issued access JWTs before their server expiry, and cannot erase browser storage when the browser refuses removal.

## Studio-issued QR offer contract (current direction)

The user explicitly approved QR issuance in Studio and independent scanning/claiming in Live, targeting browsers with camera support. This intentionally changes the authorization model: unlike the old public receiver locator, the new QR is a bearer capability for one complete saved snapshot. Anyone who photographs/copies it may claim first within ten minutes, unless cancelled. It is not an encrypted text ID, public locator, library permission or account/device credential.

### Issuance, claim and owner management

- `OfferAccountClient.issue(scriptId, expectedVersion)` uses captured-owner verified-token transport, generates a fresh UUID and random 256-bit `oculyr_claim_v1_` capability in Studio memory, and sends only a SHA-256 digest over the purpose `offer-claim:v1:`. The server reads the verified owner's saved version under a script lock, freezes all cues/settings and returns metadata, never the secret or snapshot.
- `OfferQr` keeps the capability private. Explicit `qrPayload` access produces `oculyr-text:1:<offer-uuid>:<claim-capability>` for later local QR rendering. Ordinary JSON serialization does not reveal it. Expiry, disposal, owner-client close or known claimed/cancelled/expired status clears the local capability/timer; copied strings/images and forensic memory erasure are not guaranteed. Hiding/forgetting does not cancel server authority.
- `OfferIssueError` contains only safe error information and the attempted offer UUID. After uncertain creation, the owner can explicitly inspect/cancel that UUID; the lost secret is not recovered or exposed from the server, and issuance is not automatically replayed.
- Owner `status` and `cancel` return only `{id, scriptId, version, expiresAt, state}`. They are owner-checked and never expose claim hashes, capabilities or private snapshots. Cancel returns the actual terminal state: ready becomes cancelled, but claimed remains claimed and expired remains expired. It never pretends to recall delivered offline text.
- `OfferClaimClient.claim(qrPayload)` validates only the distinct new scheme/version/UUID/canonical capability. It never follows a URL or selects an endpoint/project from the QR. Trusted public build configuration chooses the service. Old public locators, short codes and device credentials are rejected.
- Claim reserves the offer ID locally before dispatch, performs one request and does not replay after failure/uncertainty. SQL locks the matching ID/digest, rechecks expiry, returns exactly one complete snapshot and atomically clears stored payload/digest. The receiver gets `LoadedSession` without account/library/network authorization; local `end()` drops its owned text reference. Actual Live engine/UI cleanup remains its frontend checkpoint.

### Routes, private storage and capacity

All paths are relative to `${SUPABASE_URL}/functions/v1/`:
- `POST connect-account/offers`: `{id, scriptId, expectedVersion, claimHash}` → ready metadata.
- `POST connect-account/offers/:id/status`: empty object → owner-only metadata.
- `POST connect-account/offers/:id/cancel`: empty object → actual owner-only terminal metadata.
- `POST connect/offers/:id/claim`: `{capability}` → one complete `{requestId, script, cues}` snapshot.

Migration `20261207000200_session_offers.sql` adds RLS-enabled `private.session_offers`, a private metadata helper and four empty-search-path, service-only RPCs. Ordinary clients cannot inspect storage or impersonate owner RPCs. No prior committed migration was rewritten. Account gateway JWT/Auth verification, exact-origin CORS, no-store, streamed-body/response bounds and deadlines remain unchanged. The snapshot envelope is checked against 4 MiB before admission; request bodies remain capped at 16 KiB.

Independent fixed-minute budgets are issuance 10/owner and 100/shared-source/global; owner management 60/owner, 300/shared-source and 3,000/global; claims 60/offer, 300/shared-source and 3,000/global. Failed attempts commit budgets separately, and forwarded-IP spoofing cannot reset identity. Atomic admission caps pending ready snapshots at five per owner and 100 globally; cancellation/claim frees capacity. Capacity rejection maps to a safe 429/Retry-After rather than widening table privileges.

Expiry always denies access after lock waits. Bounded traffic-driven cleanup clears expired payload/digest authority and removes tombstones older than 24 hours; no scheduled inactivity deletion/physical-erasure guarantee is claimed. User deletion cascades owned offers. No hosted migration/function deployment was performed; inspect the real ledger and approve exact dependency/function scope before any hosted action.

### QR artifact boundary

The recognizable claim prefix remains in local-runner output redaction and HTTP report checks. QR2 additionally prohibits rich protected Auth reports and explicit screenshot/PDF/video/trace capture. Its wrapper preloads a narrowly scoped filesystem guard before runner/workers to block Playwright's otherwise unconditional failure-context writes before persistence; `preserveOutput: never` alone is not sufficient. A custom reporter emits fixed case labels, pass/fail/skipped counts and only allowlisted source filenames/bounded integer assertion lines. It never serializes titles, messages, stacks, DOM, stdout, annotations or attachments. Static spec preflight and fixture capture guards add defense in depth.

Canonical XML regeneration is the structural report allowlist; encoded/compressed/binary files, extra XML attributes/text, rich reports, symlinks, unexpected output trees and unvalidated bookkeeping are rejected and all protected reports suppressed. The wrapper withholds browser subprocess output entirely, validates/removes safe Playwright bookkeeping, and CI independently rescans before uploading only `test-results/studio-auth.xml`. A plaintext token pattern cannot detect QR pixels. Real encode/decode/claim tests keep the canvas pixels and payload in memory only; visual unit fixtures are explicitly non-authorizing.

## Receiver-first handoff contract (superseded, temporary compatibility)

The earlier receiver-first implementation remains tested while both UIs transition to Studio-issued offers. Its public `oculyr-session:1` locator is not a secret claim QR and cannot authorize the new offer API. The current Studio code-input sender and Live sample browser remain unchanged in QR1; neither should be presented as the requested generator/scanner feature.

### Narrow protocol

- `HandoffClient.start()` generates a private 256-bit proof in memory and submits its SHA-256 digest. The server issues an eight-character code, UUID, ten-minute expiry and two-second minimum polling interval. Codes use a separate `handoff:code:` HMAC purpose; legacy codes/requests do not authorize this protocol.
- `handoffQrPayload`/`readHandoffQrPayload` validate the versioned, non-network locator `oculyr-session:1:<request-id>:<code>`. It is not a text ID, proof, bearer or arbitrary URL. It cannot download data without the original private proof and a verified account's explicit attachment.
- `HandoffAccountClient` uses the same captured-owner, last-server-verified synchronous/asynchronous token transport as the legacy client. Studio looks up the code and attaches `{id, code, scriptId, expectedVersion}`. The server reads the selected owner's saved script/cues under a parent lock; no client-supplied text/owner or automatic draft upload is accepted. Wrong versions fail instead of silently sending newer or different content.
- Attachment freezes the complete saved text, blank cues, independent presets, per-cue overrides and display settings. Later Studio edits do not alter it. No device record, library grant or continuing credential is created.
- `PendingHandoff.poll()` returns only waiting/ready metadata. `waitUntilReady(signal)` is bounded by the original ten-minute monotonic deadline, minimum intervals and server rate feedback. It stops on abort/error rather than silently retrying network failures; the later UI owns visibility-based cancellation. Concurrent polls do not overlap.
- `consume()` clears local proof authority before its single request and aborts stale polling. SQL locks the request, rechecks expiry, returns exactly one complete snapshot and clears stored snapshot/code/proof hashes atomically. Competing, consumed, expired and cancelled requests cannot retrieve it again. Even after a known failure or uncertain/lost response, this client requires a new handoff rather than replaying consume.
- The returned `LoadedSession` has a private text reference and no account/network methods. `end()` drops that reference idempotently; this is not forensic memory erasure or erasure of references a caller copied. Live's later End session implementation must additionally stop/drop the playback engine, drafts, UI content and pending requests.
- Receiver cancellation needs its proof; Studio cancellation is allowed only for its own attached, undelivered request. Studio cannot cancel another owner's attachment, alter a sent snapshot or remotely recall delivered offline text. Once loaded, no ongoing authorization/channel is required.

### Endpoint surface and storage

Paths are relative to `${SUPABASE_URL}/functions/v1/`. Reuse the existing two deployment/authentication boundaries: `connect` is explicitly proof-authorized; `connect-account` retains gateway JWT verification plus Auth verification. No gateway setting was relaxed.

- `POST connect/handoffs`: `{proofHash}` → public ticket/code.
- `POST connect/handoffs/:id/poll`: `{proof}` → waiting/ready metadata.
- `POST connect/handoffs/:id/consume`: `{proof}` → one complete `{requestId, script, cues}` snapshot, never a device credential.
- `POST connect/handoffs/:id/cancel`: `{proof}` → cancellation acknowledgment.
- `POST connect-account/handoffs/lookup`: `{code}` → minimal candidate.
- `POST connect-account/handoffs/attach`: `{id, code, scriptId, expectedVersion}` → receipt identifying the reviewed saved version.
- `POST connect-account/handoffs/:id/cancel`: empty JSON object → owner-only pending cancellation.

New migration `20261207000100_session_handoffs.sql` adds RLS-enabled `private.session_handoffs` and four service-only RPCs with empty search paths. Ordinary clients have neither direct table access nor RPC execution. The snapshot envelope is checked against 4 MiB before attachment, so an oversized response is not consumed and lost after HTTP serialization. Existing 16 KiB streamed-body limits, deadlines, exact-origin CORS/`Retry-After`, no-store/no-cookie/no-redirect transport and safe diagnostics remain.

Separate persistent fixed-minute budgets are initiation 5/shared-source and 60/global; account operations 10/owner and 100/shared-source/global; receiver operations 60/request, 300/shared-source and 3,000/global. Sixty per request leaves room for consume/cancel after two-second polling. Failures consume committed budgets; forwarded-IP headers never establish source identity. Production ingress/cost tuning remains a release gate.

Expiry denies access immediately, even after waiting for request/script locks. Bounded traffic-driven cleanup clears expired snapshot/proof/code authority and removes tombstones older than 24 hours. This is opportunistic cleanup, not a scheduled deletion guarantee during inactivity; do not promise exact retention or physical erasure. User deletion cascades owned handoffs.

Hosted Connect/handoff migrations or functions were not deployed by this work. The new migration depends on the earlier local Connect snapshot/Auth helpers; inspect the actual hosted ledger and approve the exact migration/function scope before deployment. Never use a blanket migration push to bridge historical gaps.

### Historical receiver-first Studio send UI contract (replaced by QR2)

Settings has a Send to Live panel with explicit cloud-text selection, session code or validated QR-payload input and optional local browser camera decoding. The cloud editor has an entry point that preselects its text without putting content/codes in URLs. Local mode explains that verified cloud writing is required and never uploads local data.

`CloudStore.savedScript(id)` returns the acknowledged record only when its content still matches the current draft and loading/conflict/disposal does not block it. This intentionally uses the server version, not an optimistic version counter, and does not treat `flush()` returning as save success. Review shows title/type/cue count, selected timing, display, saved version and expandable independent settings. A source change invalidates review; sending rechecks the captured record, and other-tab saved-version changes are rejected by the server.

The handoff controller serializes operations, rejects mismatched QR request IDs, expires reviews, honors account cooldowns and clears private state on sign-out/account switch. Account clients and source subscriptions are effect-owned, with lifecycle generations to support Strict Mode and reject late old success/auth-error responses. No device-list lookup, persistent pairing or cloud Live-default permission is requested.

Successful attach means only that the reviewed snapshot was offered. Receipts are in memory for this sign-in, explicitly not playback/receipt status; no ongoing polling is performed. Unknown send outcomes retain a cancellation target instead of automatically replaying the send. Pending cancellation has explicit confirmation and never claims to erase delivered text. Expired or unavailable/consumed transfers cannot be labeled successfully cancelled. Closing/reloading Studio loses these in-memory receipts; server expiry still bounds undelivered authority.

Camera use requires an explicit action, secure context, `getUserMedia` and a native QR-capable `BarcodeDetector`. Unsupported/denied/failed scanning retains manual code/paste input without new dependencies. Decoding is serialized/bounded, frames remain local, arbitrary URLs are never followed, and a recognized locator only fills the field; it never sends automatically. Tracks/timers are stopped on recognition, Stop, hidden/pagehide, route exit, logout and disposal, including permission resolving after cleanup. Camera mocks test lifecycle plumbing only, not real camera recognition or glasses hardware.

## Legacy Connect backend and shared-client contract (temporary compatibility)

Checkpoint 8 implements the legacy backend/shared client. Studio's checkpoint-9 device screens were replaced and removed in 10b, including their obsolete frontend tests. Legacy backend/shared tests remain required until explicit 10d retirement. Do not integrate these routes into Live or expand their product scope. Setlists remain excluded.

### Authentication and pairing

- `connect-account` retains gateway JWT verification. It also asks Auth to verify the presented token and rejects anonymous/unconfirmed accounts. Account identity comes from the verified user, never request JSON. The shared account client checks the token's subject against its captured owner to prevent accidental account switching; that decoding does not replace server verification.
- `connect` disables gateway JWT verification because proof/device credentials are not Supabase JWTs. Public initiation does not authorize content access. Poll/exchange require the original proof; every device operation resolves and rechecks its credential/revocation state inside its SQL transaction. Only the server role may execute privileged `connect_*` RPCs; clients cannot directly inspect private tables.
- `ConnectClient.startPairing(name)` generates a random 256-bit proof. Only its SHA-256 digest is submitted initially; the proof stays private in the returned `PendingPairing`. Its public ticket contains an eight-character code, request ID, expiry and polling interval. Server code digests use purpose-separated HMAC-SHA-256 with `CONNECT_HASH_KEY`; plaintext codes/proofs are not stored in SQL.
- Approval is a row-locked first-owner claim and creates pending device metadata. It is not a connected/paired state until successful proof exchange installs a credential. Metadata distinguishes pending, paired, expired and revoked; paired does not guarantee the device is online.
- Exchange locks/rechecks the request and device, expiry and revocation, then atomically consumes the proof and installs a fresh credential digest. The secret is delivered once. Rotation atomically replaces that digest, invalidating the previous credential. A lost/cancelled uncertain exchange or rotation response requires re-pairing, not replaying a secret response.
- `PendingPairing.poll()` enforces the minimum interval; `waitForApproval()` uses bounded cancellable waits, reported expiry and a ten-minute hard cap. `cancel()` clears the proof and aborts pending work. `DeviceSession` holds its opaque credential in private memory, rejects cross-owner/mismatched responses and clears authorization on 401 or uncertain rotation. `AccountConnectClient` accepts synchronous or asynchronous verified-token getters, is bound to one owner/generation and must be closed on account changes. Studio uses `AuthController.tokenFor(owner, epoch)` rather than a copied token or mutable SDK session.
- No device secrets are stored in Web Storage/cookies/service workers. Clearing references is not a secure-hardware or forensic-memory-erasure guarantee. Same-origin JavaScript/XSS remains a bearer-token threat. Revocation stops subsequent authorized calls; it cannot recall responses already in flight or erase downloaded script objects.

### Endpoint surface

Paths below are relative to `${SUPABASE_URL}/functions/v1/`. Use the shared client rather than manually persisting/exposing bearer values.

- `POST connect/pairings`: `{name, proofHash}` → public ticket/code.
- `POST connect/pairings/:id/poll`: `{proof}` → pending/approved status; minimum two-second polling.
- `POST connect/pairings/:id/exchange`: `{proof}` → device metadata and a one-time credential.
- `GET connect/device`: authenticated device metadata.
- `GET connect/scripts?cursor=...`: at most 100 owner-scoped summaries with a validated next cursor.
- `GET connect/scripts/:id`: complete ordered `{script, cues}` snapshot, including blank cues and inactive overrides. The shared client validates/maps it to `Script`; content loading is not cue-by-cue.
- `POST connect/scripts/:id/defaults`: `{expectedVersion, mode, preset}` → updated complete script snapshot. Only the selected allowed preset/default mode changes; cues/inactive presets remain. Locked version comparison prevents silently overwriting Studio edits.
- `POST connect/credentials/rotate`: empty JSON object → metadata and a one-time replacement credential.
- `POST connect-account/lookup`: `{code}` → minimal pending-device candidate.
- `POST connect-account/approve`: `{id, code}` → pending device metadata; the candidate ID must still match.
- `GET connect-account/devices?cursor=...`, `PATCH connect-account/devices/:id` with `{name}`, and `POST connect-account/devices/:id/revoke` with an empty object provide owner-only management.

All protected device calls use an opaque device bearer, not a service key or mutable Studio SDK session. Public API keys identify configuration; they are not device authorization. Request schemas reject unknown owner/system fields and non-finite/coerced numbers. JSON request streams are capped at 16 KiB, document responses at 4 MiB, and both server/client enforce time bounds. Client fetch disables redirects, cookies and caching. Handler data/errors use `no-store`, exact-origin CORS, `Vary: Origin` and safe fixed error codes; only `Retry-After` is exposed for browser cooldown feedback. Diagnostics never echo bodies, credentials or authorization headers.

### Historical Studio device management (removed in 10b)

Cloud Settings keeps Connect state in a separate account-bound memory store. Explicit code lookup opens a native review dialog showing the requested name, expiry and access warning; approval requires a separate action. A name is not an identity guarantee. Expired candidates are disabled locally and the server authorizes every submission. Unavailable responses deliberately cover missing, expired, consumed or other-account requests rather than revealing claim details.

The device list distinguishes approved/awaiting exchange, paired, expired and revoked. Paired is not online presence; last seen is a server timestamp or “Never seen.” Refresh/Load more are explicit, ordered and deduplicated; partial results and stale metadata are labeled. There is no background device polling. Rename validates trimmed names and revocation requires confirmation, retains revoked metadata and explains the offline-copy limitation.

Single-flight actions prevent an older list response from overwriting a mutation. Logout/account changes abort the client, clear candidates/device metadata and ignore late results. Dismissed lookups cannot reopen a review. Cooldowns apply to all Connect request controls and survive Settings navigation within the cloud session. Hidden pages suspend display timers; returning recomputes deadlines without starting network polling. No mutation automatically retries after an uncertain response; users are directed to refresh/reconcile. Local workspaces never invoke Connect or imply synchronization.

### Abuse policy and server configuration

Persistent PostgreSQL budgets commit separately before the business operation, so proof/code failures and transaction rollback do not refund attempts. Fixed one-minute limits are initiation 5/source and 60/global; account lookup/approval/management 10/account, 100/source/global; polling 30/request, 300/source and 3,000/global; exchanges 30/source and 100/global; device calls 60/device, 300/source and 3,000/global; writes/rotation 10/device and 300/global. Device subjects follow the stable device ID, so credential rotation cannot reset quotas. Responses include a bounded `Retry-After` when limited. Expired budget/request cleanup is bounded and indexed.

Forwarded-IP/real-IP headers are deliberately not trusted. Current callers share one fail-closed source bucket, alongside account/request/device/global limits. This is a conservative local-prototype safeguard, not a validated production distributed-abuse policy. Establish trusted hosted ingress provenance, tune quotas/cost limits and verify spoof resistance before production deployment; do not enable header trust merely to make a test pass.

The function runtime requires its platform Supabase URL/server key, a server-only 64-character lowercase-hex `CONNECT_HASH_KEY` and comma-separated exact `CONNECT_ALLOWED_ORIGINS`. Only placeholder examples are committed under `supabase/functions/.env.example`; never put privileged values in `VITE_*`. Missing/invalid configuration fails closed. Changing the HMAC key invalidates pending code lookup and changes budget identities; already-issued credentials must be revoked explicitly rather than assuming key rotation revokes them.

Use `npm run test:connect`, not a hosted URL or raw reset command. The runner uses fixed loopback targets, the shared lifecycle lock, an explicit reviewed function source roster and frozen Deno locks. It privately captures status, creates isolated local accounts and an already-expired fixture, injects generated secrets via a mode-0600 temporary file outside artifacts, checks all published runtime bindings, and cleans up its fixture/file/services. Only credential-scanned `test-results/connect.xml` is uploadable; raw runtime/status/env output is not an artifact.

This run did not apply Connect migration 003 or deploy either function to the hosted project. Recorded hosted base/cleanup migration actions belong to separately approved work. Recheck actual hosted migration history and obtain explicit approval before applying/deploying Connect; do not run a blanket migration push based on a green local test.

## Local database contract and commands

Checkpoint 6 uses Supabase CLI 3.5.0, pinned in the root package/lockfile, and PostgreSQL 17. The authoritative sources are `supabase/config.json`, ordered SQL migrations and `supabase/tests/database/`. UUID database identities are distinct from local sample IDs; a future explicit local-import adapter must map them. Checkpoint 7 connects Studio's configured account mode to this schema; Live remains unconnected.

Public tables are owner-private profiles, preferences, folders, scripts, script lines and transitional device metadata. The non-exposed `private` schema holds session handoffs/snapshots, legacy pairing requests, 32-byte credential/proof/code digests and rate budgets. It has no anonymous/authenticated client access. Local endpoint/transaction success does not imply those migrations/functions exist on the hosted project before an explicitly approved deployment.

Scripts store typed scalar columns for every independent mode preset and display preference. Song permits BPM/Manual; Speech permits Manual/Time. Numeric constraints reject non-finite values, underflow and out-of-range timing, while retaining fractional beats and decimal durations. Metadata timestamps/version increments are database-owned. Auth triggers create profiles/preferences safely and migrations backfill existing Auth users.

Application persistence goes through three authenticated RPCs with empty search paths and restricted execution: `save_script`, `delete_script`, and `revoke_device`. Save calls take a caller-generated UUID, nullable expected version (`null` creates), and bounded payloads. Script patches use explicitly permitted SQL column names, not a transport-domain object; cue arrays are complete ordered replacements with stable UUIDs and contiguous zero-based positions. First committed saves return version 1; updates require the locked current version and return the incremented value. Stale versions raise SQLSTATE `40001`; unauthorized/unavailable records raise `42501`. Clients cannot submit owner IDs, identity changes or server metadata. Maximum collections are 5,000 rows with a 2 MB save payload; individual cue text is limited to 20,000 characters. Transaction failures roll back metadata, ordering, content and versions together.

Composite ownership foreign keys protect indirect references. Folder deletion unfiles scripts. Script deletion removes only its owned cues through the existing cascading foreign key. Auth deletion cascades owned data. Device issuance and server-owned status remain protected; revocation is idempotent but does not erase already downloaded offline content.

Local commands from the repository root:
- `npm run db:start`: start the isolated test stack after checking project identity/network configuration.
- `npm run db:reset`: destructively recreate only the isolated local test database from migrations; do not store important writing in this test database.
- `npm run db:lint`: inspect public/private SQL functions; warnings/errors fail the check.
- `npm run test:db`: wrapper safety regressions, local startup/reset/lint, rollback-isolated pgTAP and two-connection compare-and-swap races.
- `npm run test:connect`: refusal tests and a real local Edge Runtime/Auth/Postgres lifecycle, full script downloads, expiry, ownership, credential rotation/revocation and durable limits. Requires Deno 2.9.0 and Docker; generates private test configuration and stops its local services in cleanup.
- `npm run db:stop`: stop only this local Supabase project while preserving its volumes.

The local Auth harness additionally uses Mailpit on checked loopback port 55324, email confirmations, exact local callback URLs and bounded test-only rate limits. It generates isolated `.example.invalid` accounts through real Auth requests and reads only the local inbox. It privately captures local CLI status to pass only public connection configuration to the test build; no service key/database password is forwarded. Test credentials are generated in memory, never printed, and checked against accidental bundle inclusion.

The database lifecycle and Studio preview runners have per-user process locks with inherited ownership and stale-process recovery. This prevents concurrent checks from resetting another run's local database or colliding in Vite, which disallows simultaneous previews for one project even on different ports. Locks do not skip checks or relax strict ports/network validation. Use the root wrappers rather than bypassing them with raw preview/reset commands during parallel work.

The wrapper copies reviewed sources into ignored `test-results/database-local/supabase/`. It never copies root link metadata or private environment files; this prevents a hosted project's cached PostgREST version from controlling local images. Local project `oculyr-local`, API/database ports 55321/55322 and Docker network `oculyr-local-loopback` are fixed. Remote URLs, target overrides and extra flags are refused. Startup credentials are suppressed; other CLI output is redacted.

Docker Desktop may report all-interface VM mappings even when its macOS forwarder listens only on localhost. On macOS the wrapper requires explicit loopback-only `lsof` listeners, successful loopback connections and failed probes to every enumerated non-loopback interface address. Other platforms require loopback Docker mappings plus the reachability probes. Unsafe or unverifiable startup stops this test stack rather than skipping tests.

During validation, Docker Desktop was explicitly configured with its `local-only-port-binding` policy (not merely localhost defaults), then restarted. Actual host listeners and all 21 non-loopback interface addresses were verified before and after reset. This checks the current host; no second-device LAN test is claimed. The preference is machine-local and not part of repository configuration. Source: [Docker settings reference](https://docs.docker.com/desktop/enterprise/hardened-desktop/settings-management/settings-reference/).

Supabase CLI login/link was performed only after the user's explicit request. Link metadata stays ignored under `supabase/.temp/`. Following separate explicit approval, migrations `20261206000100` and `20261206000200` were applied to hosted project `oculyr` using an isolated, checksum-verified copy of the committed SQL. No hosted reset, seed upload, test accounts, Auth configuration changes or Edge Function deployment was performed. The uncommitted Connect migration was excluded. Future hosted changes still require separate approval.

## Validation policy

Run accumulated real unit tests, strict package/app typechecks, relevant lint, and both production builds after each checkpoint. App builds include TypeScript checks. The old root placeholder has been replaced with real Vitest commands.

### Push and pull-request CI

`.github/workflows/quality-checks.yml` is named **Typecheck, Lint, Unit and Browser Tests, Builds**. It runs on every branch push, pull request, and manual dispatch. Independent Ubuntu jobs expose specific results instead of one opaque CI result:

- **TypeScript - Shared Packages and Tests**: Node 24; `npm run typecheck` builds declarations and validates shared packages, tests and Vitest configuration.
- **ESLint - Packages, Tests, Studio and Live**: Node 24; `npm run lint` checks package/test and both app sources.
- **Vitest - Unit Tests and Coverage (Node 24/26)**: two matrix jobs run `npm run test:coverage`, enforcing all configured coverage thresholds. They upload JUnit and LCOV reports even when a test fails.
- **Vite - studio Typecheck and Production Build**: Node 24; `npm run build:studio` compiles shared packages, typechecks Studio and generates its production bundle.
- **Vite - live Typecheck and Production Build**: Node 24; `npm run build:live` does the equivalent for Live. Each frontend uploads its own production files for review, not deployment.
- **Playwright - Live Focus, Playback and Accessibility**: Node 24; installs patched Chromium, runs Meta's unmodified structure checker from a commit-pinned official checkout, builds Live and executes production-browser scenarios at 600 × 600 and 1000 × 800. Uploads HTML/JUnit reports, failure traces and screenshots.
- **Playwright - Studio Editing, Persistence and Accessibility**: Node 24; installs Chromium, builds Studio and runs production-browser checks at 1440 × 1000 and mobile 390 × 844. Covers classification, editing, timing, collections, autosave/recovery, preview, keyboard use, themes and axe accessibility; uploads reports and screenshots.
- **Supabase - Migrations, RLS and Concurrent Saves**: Node 24 and Docker; runs `npm run test:db` against isolated local services, then stops that project's containers. This is a required dependency of the fail-closed aggregate.
- **Playwright - Studio Auth, Cloud Isolation and Session Sending**: Node 24, Chromium and local Supabase/Mailpit/Edge Runtime; exercises real Auth/cloud editing plus saved-version review, actual QR canvas decoding/complete snapshot claim, status/cancellation/uncertain outcomes, expiry/cooldowns and isolation. It remains required by the aggregate. An independent always-run structural scan gates upload of metadata-only JUnit; no HTML, screenshot, trace, video, implicit failure-context or raw browser diagnostic artifact is allowed.
- **Connect - Studio QR Offers and Transitional Authorization**: pinned Deno 2.9.0 and local Docker; runs real Studio offer issuance/claim/status/cancel/capacity/quotas alongside receiver-first and legacy regressions through `npm run test:connect`. Uploads only credential-checked `test-results/connect.xml`, never status output, temporary secrets or runtime traces. Typecheck/lint jobs cover every Edge/test source with frozen locks.
- **Required Quality Checks**: waits for every preceding job/matrix, including Connect, and succeeds only when all results are `success`. Failed, cancelled or skipped dependencies cannot turn into a green aggregate result. This is the single check to select for branch protection after the workflow has run.

Each checking/build job uses `actions/checkout@v4` to retrieve source, `actions/setup-node@v4` for the runtime/npm-download cache, and `npm ci` for a locked install. `actions/upload-artifact@v4` retains reports and separate frontend build outputs for 14 days. The aggregate job uses only shell assertions, not repository code or secrets.

Jobs run in parallel; only the aggregate has dependencies. Concurrency cancels superseded runs and workflow token permissions are read-only. Production bundles are built on Node 24; shared unit behaviour is exercised on both Node 24 and 26. Local `npm run ci` executes the equivalent checks serially on the current runtime.

Local commands:

- `npm test`: all current Vitest suites, no watch mode.
- `npm run test:watch`: watch shared application/package unit-test sources.
- `npm run test:coverage`: test and enforce 90% statements/functions/lines and 85% branches.
- `npm run typecheck`: shared package and test/config typechecks; app TypeScript checks also run in production builds.
- `npm run lint`: package and both frontend linters.
- `npm run test:browser:live`: builds shared packages and Live, then runs the production Playwright suite.
- `npm run test:browser:studio`: builds shared packages and Studio, then runs its production Playwright suite.
- `npm run test:browser:studio:auth`: checks private runtime-file lifecycle, starts/resets isolated local Supabase/Mailpit, serves Connect with generated server-only configuration, builds Studio to ignored `dist-auth/`, runs real Auth/cloud/Connect checks on port 4176 and stops local services in cleanup. No external emails, hosted users or caller-provided remote targets are used. The local/unconfigured suite remains on 4175.
- `npm run test:connect`: real local one-text handoffs plus legacy pairing/device authorization, with ephemeral test secrets, explicit loopback guards and no caller-supplied remote targets.
- `npm run ci`: all current automated tests/builds, including both frontend local suites, database security, real Studio Auth/cloud and Connect HTTP checks. Docker and Deno 2.9.0 are required; the official structure checker is a separate CI step.

Playwright defaults to four workers locally and two when `CI` is set. Override either with a positive integer in `PLAYWRIGHT_WORKERS`, for example `PLAYWRIGHT_WORKERS=6 npm run test:browser:live`. Invalid, fractional, zero, negative or unsafe-integer overrides fail before testing. CLI-native `--workers` remains available. Vitest's automatic worker selection is unchanged.

Vitest aliases Oculyr package imports to source for test/watch freshness only; production packages export built ESM and declarations. Test artifacts, coverage, compiled outputs and dependencies stay ignored. Runtime source is tested rather than only compiled declarations. Both local frontend prototypes, real Studio Auth/cloud/session-send flows, database transactions, one-text handoffs and legacy backend HTTP authorization have automated coverage. Live receive/End session remains its own checkpoint; Studio/backend success is not evidence it exists. Simulator/physical-device procedures remain explicit manual release gates.

The quality jobs configure continuous integration. The Studio CD checkpoint below adds production publishing only after their fail-closed aggregate passes. A remote Actions pass can only be verified after the user commits and pushes. Branch protection/required checks are separate GitHub settings, not configured by the workflow file.

### Studio Cloudflare Pages continuous deployment

Repository wiring is implemented; external CI credentials/settings and the first remote execution are not configured or verified by this checkpoint. Only Studio is integrated. Live deployment is a separate checkpoint.

Release flow: push/merge to `main` → all existing quality checks → configured Studio production build → isolated Pages upload. PRs, other branches and manual workflow dispatch run checks without publishing. Failed, skipped or cancelled quality dependencies prevent release. `master` is not a release branch in this repository.

The production build uses Node 24, the root lockfile and `npm run build:studio`, producing `apps/studio/dist`. It does not reuse the local/unconfigured review build. `scripts/studio-release-config.mjs` reuses Studio's runtime configuration validator and additionally requires a hosted HTTPS `<20-character-project-ref>.supabase.co` URL without a non-default port and a non-placeholder public publishable/legacy anon key. Missing settings, local endpoints and privileged keys fail with fixed diagnostics that do not reflect the input. Custom Supabase domains require an explicitly reviewed validator change; no remote authentication probe or hosted-backend readiness is implied by configuration validation.

Configure these repository Actions settings under GitHub Settings → Secrets and variables → Actions:

- Secret `CLOUDFLARE_API_TOKEN`: a dedicated Cloudflare token with Account → Cloudflare Pages → Edit, scoped to the account containing `oculyr-studio`. Do not reuse/export an interactive Wrangler OAuth credential or paste a token into source, logs or chat.
- Variable `CLOUDFLARE_ACCOUNT_ID`: the 32-character account ID containing the existing Pages project.
- Variable `STUDIO_SUPABASE_URL`: the intended hosted project's public HTTPS URL.
- Variable `STUDIO_SUPABASE_PUBLISHABLE_KEY`: that same project's public publishable key, or its legacy anon key. These two Studio settings are deliberately browser-public; never supply a service-role/secret key or database password.

The existing project name `oculyr-studio` and production branch `main` are explicit workflow constants, not implicitly created projects or arbitrary interpolated command input. Confirm that project's production branch remains `main`. Read-only discovery found no Git integration, so there is no duplicate Cloudflare Git build to disable. If Git integration is later added, disable its automatic production/preview deployments before relying on this quality-gated upload; an independent Git deployment does not wait for GitHub CI.

Only the public Supabase variables reach the build step. A SHA-named, one-day artifact from that same workflow run carries the configured bundle into a separate upload job. The upload runner has no repository checkout/package scripts and uses its own `studio-pages` directory, Node 24, commit-pinned actions and Wrangler 4.171.0. Cloudflare credentials are limited to upload-job preflight/publishing. The GitHub token stays `contents: read`; no deployment/comment write permissions are required.

Production push runs are not automatically interrupted; PR and manual event concurrency is isolated from production. Uploads serialize under one Studio production group and recheck `heads/main` immediately before publishing. A stale revision is explicitly skipped, and an API/settings error fails closed. A push arriving during an already-started upload may leave that revision live until the newer revision passes checks; deployment is not transactional with GitHub branch updates. Superseded pending runs need not deploy.

Publishing records the checked commit SHA and explicitly uses `--branch=main`. To roll back through this pipeline, review/revert the bad source change and push a new `main` revision through the same checks. Rerunning an old non-tip workflow will not roll production back. Emergency dashboard rollback is a separate explicitly approved action. One-day release artifacts are not a long-term rollback archive.

Before activation, separately verify production Auth callback/recovery URLs, backend schema/functions and exact-origin CORS, CSP/security headers, SPA deep links and intended DNS. This pipeline neither migrates Supabase nor changes Auth, DNS or headers. In particular, local QR tests are not proof that hosted QR routes are deployed. The independently authored `apps/studio/public/_headers` must be reviewed in its own change; this checkpoint leaves it untouched.

`npm run test:deployment` runs eight Node regression checks, including execution of the actual embedded publish guard against current/stale revisions, missing settings and GitHub API errors. Both CI unit-runtime matrix jobs and local `npm run ci` require them. `npm run lint:deployment` syntax-checks both scripts and is included in root lint. Validate workflow semantics with `go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12 -color .github/workflows/quality-checks.yml` when Go/toolchain downloads are available.

Sources: [Cloudflare Pages CI/direct upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/), [Git integration and disabling automatic deployments](https://developers.cloudflare.com/pages/configuration/git-integration/) and [production branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/).

## Sync package API and decisions

- `@oculyr/shared-types` exports readonly domain entities, script/cue/preset/display parsers, branding, limits, default factories and bounded dial helpers. Parsers accept `unknown`, do not coerce strings into numbers, copy/freeze nested values, and strip unrecognized document fields.
- IDs in the offline/domain contracts are nonblank strings so local samples/drafts work; database/transport UUID validation and ownership enforcement belong to the backend/API boundary. Folder/profile and Connect device mappings validate account-scoped responses; Live device transport integration remains a separate checkpoint.
- Cues are ordered by unique numeric `position`; gaps are allowed, duplicate IDs/positions are rejected, and blank text is preserved.
- Sparse cue arrays produce a domain validation error. Document timestamps require actual calendar dates, 00–23 hours, a timezone, and up to nine fractional-second digits; JavaScript date rollover is not accepted.
- `createBpmTimeline`, `createTimeTimeline`, and `createTimeline` produce immutable timelines. Overrides apply only to their own mode. `cueIndexAt` returns the next cue at an exact boundary and the cue count at terminal completion.
- The 600-second cap applies to time-mode duration values, not an arbitrary cap on BPM beat counts. Computed BPM durations and total timelines must remain finite, positive and representable.
- `PlaybackEngine` accepts cues, optional mode/presets and an optional `Clock` function. `getSnapshot()` is a stable cached read; `subscribe()` returns an unsubscribe function. Listeners are synchronous and should not throw or issue reentrant commands.
- The host calls `tick()` while active. All commands reconcile the injected clock before acting; there are no engine timers, network requests, DOM access or React dependencies.
- `start` begins/resumes, `pause`/`resume` preserve position and countdown, `restart` reapplies the selected preset's start/countdown, and `stop` returns to idle at that configured start.
- `next`, `previous`, `seekCue`, and timed `seekPosition` reset the target cue's progress and cancel countdown. Seeking after completion leaves playback paused; previous from completion selects the final cue for replay. Selecting past the final cue ends.
- In manual mode, elapsed time never advances a cue. `select` starts/resumes from idle/paused, pauses countdown, advances a playing manual session, or pauses automatic playback. A completed session requires explicit restart/navigation.
- `switchMode` and active-mode `setPreset` keep the current cue but reset progress/cancel countdown during a session. While idle they apply the selected preset's configured start/countdown instead. Ended state stays ended. Inactive preset updates do not disturb active playback.
- Manual snapshots have null timed position/duration/cue-progress; cue-count progress is separate from automatic elapsed-time progress. Empty scripts expose index -1 and null cues; starting ends immediately.
- Completed automatic sessions report exactly 1 for both total and final-cue progress, independent of fractional timeline rounding.
- `TapMeasurement` supports an injected clock or explicit monotonic timestamps. `tap` reports acceptance/rejection and inactivity resets; `reset` clears history; `confirm` returns validated BPM or milliseconds only after four accepted taps and an in-range result.
- Tap intervals below 80 ms are rejected as duplicates; non-monotonic/non-finite timestamps are rejected without changing the accepted baseline. Other short/long measurements remain visibly out of range instead of being silently clamped. Resets happen on the first tap after 65 seconds (BPM) or 630 seconds (time).
- Stability uses the population standard deviation divided by mean interval; at most 10% variation is labeled stable once four taps exist. Unstable in-range measurements can still be confirmed deliberately. The interval window holds at most eight values.
- Known limitations: this is local clock synchronization only; lifecycle suspension policy belongs to the app adapter; durable presets require persistence adapters; input deduplication depends on one host activation path, not a gesture SDK or engine debounce.

For Live, apply current official toolkit validation and keyboard/browser quality gates; adapt invocation to the root workspace lockfile without patching dependencies or validators. Browser infrastructure, local Supabase/Docker, and the simulator extension may require explicit local setup; record failures honestly.

No physical-hardware, load/security-audit, production-deployment, or performance claims are supported by a successful desktop build alone.

## Live prototype route ledger

- This ledger records the latest user-directed flow and supersedes the earlier prototype's Start/Ready/Begin and mandatory Use once confirmation screens.
- A persistent brand/header strip sits above the routed area: the actual Oculyr logo-with-text and Live label on the left, with adjacent Home and settings-cog controls on the right. Home stops playback, clears temporary preparation state and returns to track selection. Settings is available from every screen and pauses playback; native Back returns to the previous screen. Directional access to these controls is browser-tested. The header uses the toolkit ButtonGroup and public icon-source interface, with an exported filled Home icon and an app-owned filled cog SVG.
- `/`: `Page` titled Select track, local-samples metadata; one `VerticalList` of original sample scripts. Initial focus is the first track; activating it opens sync-method selection.
- `/settings`: `Page` with one `VerticalList` of global layout, size, alignment, colour and indicator preferences. Choice rows cycle the displayed setting; integrated switches have one change path. Settings apply across texts, are memory-only, and are labeled session-only. Back restores the Home Settings trigger.
- `/scripts/:id`: Page titled Sync method with adjacent actionable rows based on type: Song → BPM/Manual; Speech → Manual/Time. Initial focus is the first allowed method. BPM opens BPM setup; Time opens its duration dial; Manual starts the lyrics view immediately.
- `/scripts/:id/bpm`: Song-only Page titled BPM setup with Set BPM and Tap sync choices. Speech deep links replace this URL with its allowed method-selection route. Tap measurement computes the arithmetic-mean interval before converting to BPM.
- `/scripts/:id/timing`: toolkit-coordinated dial, tap and Advanced phases share one route. Main controls are Continue, −10, −1, +1, +10, Tap sync and Advanced. BPM changes by whole BPM; time changes by standard-selector stops. Bounds clamp explicit adjustment commands without wraparound. Continue or selecting the dial applies the current value and opens lyrics immediately; tap Confirm does the same after four valid taps. Tap-to-manual adjustment transfers the measured value for fine-tuning. There is no mandatory Ready/Begin or Use once screen.
- Advanced options have persistent visible labels: exact BPM/seconds, beats per cue, start offset in seconds, and count-in beats/seconds. Fractional beats and decimal durations remain valid. The former default `4` means beats per cue; `0` offset starts at the beginning. Count-in `0` starts immediately. Apply options returns to the dial; Cancel discards those edits; Save default persists locally and opens lyrics after a successful save.
- `/scripts/:id/perform`: one ScrollView for cue content/progress and a bottom action rail. Manual initially focuses the text pane: logical Left selects the previous cue, Right selects the next; two separate Right inputs advance twice. Previous, Next and Skip buttons are removed. The manual rail contains only Restart, Adjust sync and Exit. Up/down retain browser/Toolkit scrolling and focus handoff to the rail/header. Horizontal input elsewhere navigates controls normally, not cues. Automatic has Pause/Resume, Restart, Adjust sync and Exit, with no manual cue-navigation controls. Adjust sync pauses and reopens method selection; applying a new method or timing preserves the current cue and resets its progress. Re-entry from normal Back/Settings remains paused until an explicit user action. Adjustment navigation replaces entries to avoid growing the nested wizard. Exit returns directly to track selection.
- Error branches use `ScrollView` and clear status copy. No custom global focus manager, duplicate Enter handler, reserved gesture binding, custom toolkit material, or icon is needed. Layout uses flexible percentage/grid sizing and toolkit spacing/typography/colour tokens. Large current-cue type is a teleprompter-specific exception pending actual device readability testing.
- Runtime polling/render updates are bounded to 10 Hz while automatic playback/countdown is active; the engine clock stays authoritative. Hidden pages pause and require explicit resume. Sample texts are fully bundled, not fetched cue by cue.

### Local prototype use and limitations

From the repository root, run `npm ci`, install the test browser with `npm exec -w apps/live -- playwright install chromium`, then `npm run ci` to validate all current checks. For local review, build with `npm run build:live` and serve using `npm run preview -w apps/live -- --host 127.0.0.1 --port 4173`. Arrow keys move focus; Enter activates. Use browser history/system Back for route return; horizontal rail actions can extend off-screen and are reached directionally.

The bundled original samples include lyrics, a short speech and wrapping stress content. Select a track and sync method. For BPM choose Set BPM or Tap sync; for Time set the duration; Manual starts immediately. After manual timing adjustment, Continue opens lyrics. After tap measurement, Confirm opens lyrics; Adjust manually allows fine-tuning first. Home starts over and the settings cog opens global preferences from anywhere. Performance keeps manual/automatic navigation separate and adds Adjust sync to both.

Continue/Confirm use the timing for the current performance; temporary values clear on Exit or Home. Advanced → Save default stores validated timing/mode settings locally and starts playback; independent modes survive reload. This is not Supabase/cloud synchronization. Selected, displayed, applied and saved Live BPMs round to the nearest integer; legacy decimal BPMs normalize with feedback. Raw tap intervals, fractional beats and decimal time durations remain precise. Invalid tap measurements retain boundary feedback and cannot be confirmed. Storage errors remain recoverable and do not claim success.

There is no direct Use BPM/Go manual button in performance. The explicit Adjust sync flow now provides user-requested method changes while keeping the current cue.

Manual directional input follows Meta's documented [input/navigation contract](https://wearables.developer.meta.com/docs/develop/webapps/build/input-and-navigation/): both glasses touchpad and available Neural Band directional inputs reach the page as standard arrow-key events. The application handles only unmodified Left/Right within the focused text region. Key repeats are ignored; separate direction events each move one cue. Manual swipes remain discrete: there is no proprietary swipe event or double-swipe detector. Timing adjustment separately opts into standard continuous Pointer Events, described below. Physical gesture mapping/recognition on either input device still requires hardware evidence.

### Live gesture input matrix

The user's physical mappings define hardware acceptance, not independently detectable JavaScript gesture names:

- **Select / confirm:** Neural Band index–thumb pinch; glasses single-finger tap. Use the focused Toolkit control's activation through host Select/Enter, with one callback. This is not a positioned desktop mouse click or an extra synthesized Enter-to-click handler.
- **Back:** Neural Band middle–thumb pinch; glasses two-finger tap. Leave native shell Back/history and the native exit boundary intact.
- **Left:** band swipe left; glasses swipe backward. Use ArrowLeft for cue navigation only in focused manual text, otherwise Toolkit spatial focus/adjustment.
- **Right:** band swipe right; glasses swipe forward. Use ArrowRight under the same scope; two separate actions move two cues.
- **Up / down:** band swipe up/down; glasses swipe up/down where supported. Let the browser/Toolkit scroll and move focus, including leaving the text/dial for header/rail controls.
- **Continuous adjustment:** band pinch-and-drag; glasses touch-and-drag where supported. Standard pointer capture and relative horizontal displacement adjust only the timing dial. Body-level `touch-action: none` is present in the initial stylesheet because the host reads this opt-in once per page load.
- **Text entry:** band handwriting/system composer or glasses system composer where available. New workflows are deferred to v2 as specified above.

Timing drag uses the dial's actual available width rather than a presumed device coordinate scale: one full-width horizontal displacement spans the selector range. A normalized 1% movement threshold distinguishes stationary input; predominantly vertical and secondary-pointer movement do not change timing. BPM stays whole-number and bounded; Time uses the existing standard stops. Custom decimal values remain unchanged until deliberate adjustment, and returning to the drag origin restores the original custom value.

Drag release never starts playback or saves defaults. Cancel/lost capture, hidden pages, pagehide/blur, keyboard interaction, starting interaction on another control, and phase/route teardown release tracking; later stale motion cannot change the value. Captured dragging can continue beyond the dial's bounds until released or cancelled. A subsequent host Select/Enter or Continue confirms the draft. Keep directional adjustment and −10/−1/+1/+10 available when drag is absent. Real touch-drag availability and coordinate feel remain hardware gates.

### Reference-inspired Live visual hierarchy

Use the original wordmark plus Live label on navigation, method, timing, settings and missing screens. The compact performance header uses the original eye artwork; global Home/settings stay visible. Keep the brand outside route scrolling so content and page transitions cannot remove it.

Performance uses a dominant current cue, secondary previous cue and mint upcoming cue, with compact count/progress/timing/status regions. Timing/tap screens use prominent mint readouts. The supplied screenshots guide hierarchy rather than exact landscape geometry: use public Toolkit components/tokens, no fake ruler control or component-internal styling, and retain all existing display options and Song/Speech restrictions.

Pairing, account data and cloud save are not implemented in this Live prototype. The production build generates an app-specific, content-versioned service worker that caches only the public shell/assets. First installation requires online access; a controlled reload enables cold offline script loading. Updates wait for old clients to close, rather than replacing code during performance. Tests cover cached cold loading, warm playback, failed precaching, prefix-scoped cleanup and online fallback when cache access fails. These are Chromium results, not physical-glasses eviction/suspension guarantees. No credentials or private API responses are cached.

Meta's standalone full helper currently stops before browser execution because it expects an app-local `package-lock.json`. Oculyr intentionally retains a single authoritative root workspace lockfile. No duplicate lockfile or patched checker was introduced. Meta's separate official structure validator and the workspace-native browser suite are run instead; this is not a claim that the standalone helper passed.

The reference guide's old exact Playwright/Sharp pins had known high-severity advisories. The prototype instead uses patched Playwright 1.65.2 and Sharp 0.35.6. UI Toolkit packages are pinned to 130.33.0. The official structure validator is pinned to reference revision `61e20dcbcd9435d585fa99a5c56c603acbc71988` in CI.

Vite reports a raw JavaScript chunk above 500 KB (about 206 KB gzipped). This warning is retained, not hidden by raising the limit. Startup network/CPU profiling, official simulator use and physical-device readability/battery/suspension tests remain release work; a passing desktop build or browser test is not evidence of those capabilities.

## Deferred battery-efficiency optimization

User request: prioritize battery efficiency in a later optimization pass, not during the current checkpoint.

- Profile idle, manual and automatic playback on physical glasses before making battery-life claims.
- Investigate fewer timer wakeups and React renders, cue-boundary scheduling, adaptive progress updates, and eliminating unnecessary animation, polling, network requests and storage writes.
- Verify cleanup when paused, hidden, suspended or exited; preserve timing correctness and the approved controls and persistent branding.
- Measure cold/warm startup, bundle and asset costs, long-session power use and thermal behaviour under comparable conditions.
- Use only documented platform capabilities. Do not add wake locks, background execution, sensors or brightness controls speculatively.
- Record measured trade-offs and regression-test changes before claiming an improvement. No battery-specific code optimization is implemented by this note.

## Evidence log

### CD1 — Studio quality-gated Cloudflare Pages deployment wiring

- Executed checkpoint 1 of approved plan `aa68fff3-d14b-485f-9f29-29b9c7787bdc`. Read-only discovery confirmed the existing `oculyr-studio` Pages project without Git integration, with a production `main` deployment from `4433980`. No Live Pages project was listed. The custom domain `studio.oculyr.app` did not resolve from this machine; no DNS change was attempted.
- Added Studio release build/upload jobs to the existing quality workflow, preserving all prior suites and the fail-closed aggregate. Publishing is push-to-`main` only, with an explicitly configured cloud-mode build, same-run artifact isolation, immutable action refs, pinned Wrangler, minimal permissions, serialized non-interrupting uploads and a current-tip guard.
- Added eight deployment regressions, including actual execution of the embedded preflight guard with synthetic inputs and tests for missing/invalid/public/privileged configuration without reflected private diagnostics. They are required in both CI unit-runtime matrix jobs and local `npm run ci`. Root lint includes the new scripts. No dependency or root lockfile change was needed.
- Validation passed: `npm run test:deployment` (8/8, zero skips); `npm run lint:deployment`; `go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12 -color .github/workflows/quality-checks.yml`; and `git diff --check`. The command chain `npm run typecheck && npm run lint && npm run test:coverage && npm run build` passed strict package/test/Deno checks, app/package/Edge lint, all 315 units and both app production builds on the concurrent working-tree snapshot. Shared runtime coverage was 97.98% statements, 96.36% branches, 97.19% functions and 99.66% lines; thresholds remain unchanged. Both existing >500 kB chunk warnings remain visible.
- No whole-`npm run ci`, browser, database or Connect integration rerun is claimed for this CI-only checkpoint. The latest inspected remote run, `47747673646`, failed Live browser checks and therefore its Required Quality Checks aggregate. The new pipeline does not bypass that failure. Concurrent Studio UI/test edits continued during this work and were left untouched; the snapshot validation is not final acceptance of those separate edits.
- Activation remains blocked on GitHub's Cloudflare secret/public variables, a committed/pushed workflow and a green remote quality run. Existing interactive Cloudflare login was not copied into GitHub. No hosted QR backend, production Auth/CORS/DNS, real auto-deployment, rollback, official simulator or hardware verification is claimed.
- This run made no app-source/header/backend changes, no staging/commit/push, no hosted configuration/deployment, no new project and no paid resource. Stop for review before Live CD. Suggested commit: `ci(studio): deploy Cloudflare Pages after required quality checks`.

### Cleanup — Remove obsolete setlists locally and from hosted Supabase

- Executed approved plan `fb32ced2-fd95-4e8e-942b-7739b8a92fe4`. Removed setlist domain types, workspace state, row mapping and cloud fetch/recheck paths. Deleted the dead dashboard/setlist redirects; retired URLs now use the normal not-found view. Texts, cues, folders, favourites, accounts/preferences and device infrastructure remain.
- Existing browser workspaces retain the same storage key/schema and all text/cue IDs, presets, folder links, document timestamps/versions and workspace revision. The parser discards obsolete collections; a pending-cleanup flag schedules persistence through the existing locked/latest-snapshot save path without artificially incrementing revisions. Quota failures retain recoverable writing, and concurrent-tab changes block overwrite. Fresh workspaces, loaded cloud data and exported current workspaces no longer contain setlists.
- Added forward migration `20261206000400_remove_setlists.sql`: explicit drops for the two retired RPCs, script-deletion invalidation trigger/helper and two tables, without broad CASCADE. Previously applied migrations 001/002 remain byte-for-byte unchanged; their setlist definitions are retained only as immutable migration history.
- Updated fixtures, ownership/transaction tests and the concurrency runner to exercise the current product. Removed the obsolete setlist save race; the script race still proves one committed winner and a specifically rejected stale writer. Added 16 SQL removal/preservation assertions, legacy parser/storage failure/conflict regressions, a no-obsolete-cloud-fetch assertion and browser migration coverage.
- The current working tree includes unfinished Connect work. Applied setlist-only compatibility edits to its pending shared/client shapes, device methods, HTTP handler, migration and integration tests. These feature files and pre-existing index/config/runner edits remain unstaged; they are not silently included in the cleanup.
- Working-tree `npm run ci` passed typechecks, lint and all 246 unit tests, then failed unchanged coverage thresholds because unfinished Connect runtime modules were included without their completed tests: 59.35% statements, 61.19% branches, 57.27% functions and 64.52% lines. No coverage exclusions or thresholds were changed. Separately, both builds, 158 Live checks, 40 Studio checks and 22 local Auth/cloud checks passed. The local database wrapper passed nine runner checks, SQL lint, all 270 SQL assertions including pending Connect, and the script concurrency race.
- Validated the exact staged cleanup independently in temporary detached checkout `/Users/aadar100/Desktop/oculyr-setlist-check-dsrbd107`, with copy-on-write copies of existing dependencies and no private environment files or unfinished Connect code; the verification checkout was removed after its files were checked against the staged sources. Its full `npm run ci` passed: typechecks, lint, all 246 unit tests and unchanged coverage thresholds, both builds, 158 Live checks, 40 Studio checks, nine database-runner checks, SQL lint, 214 SQL assertions, the script concurrency race and 22 local Auth/cloud checks. Cleanup-only runtime coverage was 99.45% statements and 100% lines.
- Rechecked hosted target `oculyr` (`cbgvfxiissvrcujfkjiz`) and aggregate data immediately before deployment: setlists/items and texts/cues were all empty, and history contained only 001/002. Prepared ignored allowlisted workdir `test-results/hosted-setlist-cleanup-7hz0idr1/` containing committed 001/002 plus the exact staged cleanup; its SHA-256 is `0c7512db0fef644b057444a4b0c4f5470d3844873a991166a2456a5fc65803af`.
- The hosted dry run listed only cleanup migration 004. Applied it with the explicit project target, isolated workdir and `--skip-vault`; no Connect migration, seed, test account, Auth setting or Edge Function was deployed. Post-deployment history is 001/002/004 and a repeated dry run is up to date for that approved subset.
- All 11 hosted read-only checks passed: retired tables/RPCs/helper/trigger absent; exactly six public application tables; RLS on all eight remaining public/private tables; three protected authenticated RPCs with empty search paths; owner-read policies; private-schema denial; unchanged empty text/cue collections; pending Connect excluded. Public tables are now `devices`, `folders`, `profiles`, `script_lines`, `scripts` and `user_preferences`.
- The unfinished, never-deployed Connect migration numbered 003 must be rebased/renumbered after 004 when that separate work is finalized; do not rewrite applied history or deploy it implicitly. Historical evidence below records earlier states, not a requirement to restore removed features.
- Updated active product/mobile/database contracts to remove setlists from scope. Browser-local cleanup takes effect when users load the updated Studio build; this task does not silently redeploy a frontend. Existing large-chunk/Supabase CLI deprecation warnings remain.
- Staged only cleanup-owned source/tests/migration and selected documentation changes. Prior hosted-deployment documentation and unfinished Connect work remain separate. No commit or push was performed.
- Suggested commit: `refactor: remove obsolete setlists from storage API and database`.

### Hosted Supabase — Approved base-schema deployment

- User explicitly approved applying the existing completed database migrations to hosted Supabase. Verified project `oculyr`, reference `cbgvfxiissvrcujfkjiz`, in organization `dtwecynrmrcfylehrbax`; project discovery reported ACTIVE_HEALTHY. A preflight read-only catalog query found no application tables in public/private, and remote migration history was empty.
- Found separate, untracked `supabase/migrations/20261206000300_connect.sql` and its test file. These were not deployed or changed. Prepared a fresh ignored workdir at `test-results/hosted-schema-w19upqe7/` containing only the two committed migrations, minimal non-secret configuration and the public project reference. No private environment files or local Auth/email settings were copied.
- Compared each source file with `git show HEAD:...` and verified staged bytes. SHA-256: schema migration `5effcb2ba5b1188b34cde4eb50d253b383c9a1e3b78da65e4430d46d6a14433d`; transaction migration `ce50e55e394fb030d5ec887df4dfd15ebb71280058d6752ca4ce5931f8b19697`.
- Supabase CLI 3.5.0 dry run, explicitly targeting `--remote=cbgvfxiissvrcujfkjiz` with the isolated workdir and `--skip-vault`, listed exactly `20261206000100_schema.sql` and `20261206000200_transactions.sql`. Ran the matching push with `--yes` only after reviewing that output; both migrations applied successfully.
- Post-deployment remote history contains exactly versions `20261206000100` and `20261206000200`. A repeated dry run reports the remote database is up to date for the approved migration subset; this intentionally excludes pending Connect work.
- Hosted read-only verification passed all 17 checks: exact eight public/two private table inventory, RLS on all ten, owner-read policies, owner-update checks, no anonymous application-table privileges, private schema/table/function denial to ordinary roles, no ordinary public-schema creation, five authenticated-only security-definer transaction RPCs with empty search paths, no direct script/setlist collection writes, narrow profile/device updates, Auth bootstrap trigger, complete existing-account profile/preferences bootstrap and Connect exclusion.
- Public tables now available in the Table Editor are `devices`, `folders`, `profiles`, `script_lines`, `scripts`, `setlist_items`, `setlists` and `user_preferences`. `private.device_credentials` and `private.pairing_requests` are protected infrastructure, not an instruction to expose that schema.
- No hosted reset, seed/test-data upload, hosted test accounts/emails, Auth/provider/redirect changes, Vault update, Edge Function deployment or frontend deployment occurred. The schema migration's existing-user profile/preferences backfill is intentional. No credentials or user-content rows were printed.
- This was deployment of unchanged, previously tested committed SQL, not application implementation. Verification used only hosted read-only metadata queries after applying it; no destructive local test harness was pointed at the hosted database. Full local CI evidence remains the preceding completed checkpoint, not a newly rerun deployment suite.
- Production Studio connection, Auth/email/redirect configuration and end-to-end hosted application behavior remain unverified by this schema-only deployment. Pairing and Studio-to-Live synchronization were not enabled by creating their schema foundations.
- Only this implementation evidence was changed in tracked source; no staging, commit or push was performed. Suggested commit: `docs: record verified hosted Supabase schema deployment`.

### Live refinement — Finished restart and rightmost menu

- Added a visible Restart button in the performance bottom dock only after the engine reaches Finished. Active reading remains button-free. Restart uses the existing engine restart/start commands, keeps presets/count-in/offset semantics, restores reading focus before the button unmounts, and does not navigate or grow history. The existing completed-session menu Restart remains available.
- Reordered header actions to Help (`?`), Settings, then Performance menu from left to right, with the hamburger at the far right. The original eye/Home target remains on the left; non-performance screens keep their existing Help/Settings pair.
- Added four browser scenarios at both viewports (eight checks): exact DOM/visual/directional header order on reading and controls; Manual, BPM and Time completion/restart; no Restart during active playback; full idle/focused button bounds; one activation, cue reset, subsequent progression, focus restoration, unchanged URL/history and completion accessibility.
- The first browser run stopped six new checks on floating-point intersection ratios of `0.9999998807907104` against exactly 1. Replaced that assertion with viewport intersection plus all four actual rectangle edges, allowing only 0.01 CSS pixel numerical error, both idle and focused. No viewport threshold or accessibility rule was disabled.
- Final `npm run ci` passed strict typechecks, lint, all 243 unit tests with unchanged coverage thresholds, both production builds, all 158 Live checks, all 40 Studio checks, nine database-runner checks, SQL lint, 237 pgTAP assertions, concurrent-save checks and all 22 local Studio Auth/cloud checks. Meta's unchanged structure validator also passed.
- Coverage remains 99.47% statements, 98.51% branches, 99.23% functions and 100% lines for configured shared runtime sources, not whole-app coverage. Existing chunk-size and Supabase local-flag warnings remain visible.
- Inspected completed BPM/Restart screenshots at 600 × 600 and 1000 × 800 under `test-results/live/performance-hud-bpm-comple-f7ab9-rts-once-without-navigation-*/`. Browser validation is not official simulator or physical-device evidence.
- No Studio/backend/shared-engine source changes, staging, commit, push, deployment or hosted database operations were performed. Stop for the user's review and commit.
- Suggested commit: `fix(live): show finished restart and move menu right`.

### Live refinement — Reference-aligned performance HUD and hamburger menu

- Followed the supplied Single cue, Current + next and Three cues references. Reading defaults to left-aligned medium text, with an upper-left `current / total` fraction, vertically centered cue stack and bottom progress. Previous text is smaller/secondary, the current cue is bold and the upcoming cue is mint. Removed the always-visible track title from reading; the original eye remains visible in the persistent header.
- Added a filled three-line Performance menu action beside Help and Settings. The icon is bundled through Vite so the existing public-shell asset cache includes it. Both the hamburger and selecting the reading surface open the paused `/scripts/:id/controls` route; dismissing without Resume leaves playback paused.
- The menu now exposes Resume, Select new text, Exit, the permitted inactive synchronization mode, and Adjust BPM/Adjust time only when that automatic mode is active. Completed performances offer Restart rather than a no-op Resume. Removed the redundant display-settings/menu restart entries during active playback; the global cog remains available.
- Song menus offer only BPM/Manual; Speech menus offer only Manual/Time. Use-mode actions preselect that mode on the existing synchronization page, then continue through its normal setup/confirmation. Active timing adjustment opens the existing dial directly. Applying either preserves the current cue and independent presets, and uses replacement/history return to bound repeated menu visits.
- Select new text and Exit both stop the current performance and return to the bundled-track library. Exit does not claim to close the WebView or invoke an undocumented native exit API. Browser/system Back remains owned by the existing route/runtime boundary.
- Cue counter, progress, timing and playback-status display are optional. Timing/status are hidden by default to match the quiet HUD; status remains available to assistive technology. A new Live-only session setting controls visible playback status without changing shared display contracts or Studio.
- Restyled the existing optional count-in with Get ready, a mint numeral and track identity, then the cue HUD. BPM count-in beats are represented as actual remaining seconds, not mislabeled beat counts. No new mandatory Ready/start route was introduced; confirmation still opens performance directly.
- Measured the public reading viewport with ResizeObserver to center short content while allowing long cues to grow/scroll. Added semantic headings and stopped inactive outgoing performance/menu routes from briefly rendering another interactive synchronization screen when a session ends.
- Added seven browser scenarios at both viewports for all three layouts, metadata controls, persistent branding/actions, hamburger pause/resume/history, inactive mode choices, BPM/time adjustment and cue preservation, new-text/exit cleanup and optional countdown. Updated existing counter/accessibility/menu assertions to the new user-facing contract rather than disabling tests.
- Final isolated Live production browser suite passed all 150 checks using `npm exec -w apps/live -- playwright test --config=/Users/aadar100/Desktop/oculyr/test-results/live-visual.config.ts`, after building its production snapshot with `npm run build -w apps/live -- --outDir /Users/aadar100/Desktop/oculyr/test-results/live-visual-build`. This includes concurrent timing-presentation tests, not only the new performance scenarios.
- `npm test && npm run build` passed all 243 unit tests and both production builds. Final `npm run typecheck`, `npm run lint`, `npm run test:coverage`, Meta's unchanged structure validator and `git diff --check` passed. Shared runtime coverage remains 99.47% statements, 98.51% branches, 99.23% functions and 100% lines; thresholds are unchanged. `npm run test:browser:studio` passed all 40 checks.
- The larger accumulated command including database/Auth checks was cancelled; those suites were not rerun for this refinement and no new whole-CI pass is claimed. Earlier database/Auth evidence belongs to the earlier checkpoints. No hosted database operations were performed.
- Inspected final 600 × 600 screenshots for all three cue layouts, the metadata-free HUD, BPM menu and countdown under `test-results/live-visual/performance-hud-*/`. Both 600 × 600 and 1000 × 800 scenarios passed automated checks. Browser evidence is not official simulator, Android WebView or physical-glasses/band verification.
- Existing large-chunk build warnings remain. Concurrent timing presentation changes were preserved; small semantic-token/inset/label repairs were needed for the current whole-Live structure gate. No validators, dependencies, thresholds, shared-engine contracts or Studio source were modified for this refinement.
- No staging, commit, push, deployment or persistent preview launch was performed. Stop for visual review and the user's milestone commit.
- Suggested commit: `feat(live): align performance HUD and add contextual menu`.

### Checkpoint 5h — Gesture-first Live and centered glass track browser

- Executed the user-directed visual redesign in plan `a7d0ce9e-1dbd-436f-a970-435356dfa177`. This route contract supersedes the earlier list-home, persistent performance rail and timing step-button descriptions above.
- Home uses a vertical Toolkit Pager with one centered, selectable glass track card, quiet previous/next preview surfaces, retained library position and a compact fraction. Original Oculyr artwork remains the Home target; Help and the settings cog remain global. Track descriptions explicitly identify bundled original samples.
- Reading has no action buttons. Manual Left/Right changes one cue; Select opens `/scripts/:id/controls` and pauses playback. The separate control list provides Resume, mode-appropriate timing adjustment, synchronization, display settings, Restart and End performance. Resume/Restart return through history, and repeated visits do not grow history. Timing/mode changes preserve the current cue.
- Removed increment/decrement controls everywhere, including Options. Directional inputs and optional pointer drag adjust timing; the checkmark confirms it. Options exposes tap sync and Advanced exact values, fractional beats, offsets and optional count-in. A synchronous latest-value ref prevents rapid directional inputs from dropping accepted steps.
- Reading emphasizes the current cue, with muted previous text, mint upcoming text and persistent progress/status/timing. Confirmed timing is visible by default in Live without changing the shared display default. Per-host public Toolkit materials provide quiet mint focus outside the deliberately glassy library.
- Integrated concurrent synchronization/help/checkmark work without replacing it. All eight initial structure findings were repaired in application source: semantic card-label hierarchy, explicit tokenized content inset and concise wearer-facing help. No validator, dependency, coverage threshold or test rule was modified.
- `npm run ci` passed typechecks, lint, 243 unit tests with required coverage and both production builds, then stopped at 127/128 Live checks because a service-worker script fetch returned 404 during concurrent preview/build activity. This aggregate invocation is not reported as passing.
- Final isolated Live verification passed all 128 checks: `npm run build -w apps/live -- --outDir /Users/aadar100/Desktop/oculyr/test-results/live-visual-build` followed by `npm exec -w apps/live -- playwright test --config=/Users/aadar100/Desktop/oculyr/test-results/live-visual.config.ts`. The ignored configuration preserves all tests/projects and uses a separate production snapshot, port 4184 and artifacts under `test-results/live-visual/`.
- Remaining accumulated gates passed via `npm run test:browser:studio && npm run test:db && npm run test:browser:studio:auth`: 40 Studio checks, nine database-runner safety checks, clean SQL lint, 237 pgTAP assertions, both concurrent-save checks and 22 real local Auth/cloud checks. Only repository-managed local database/auth wrappers were used.
- Meta's unmodified `validate-app-structure.mjs apps/live/src` passed with zero findings. Reviewed 600 × 600 home, reading, synchronization, timing/Advanced and modal-help captures, plus the 1000 × 800 centered home capture. Evidence remains ignored under `test-results/live-visual/`; user visual acceptance is separate from automated checks.
- Existing large-chunk build warnings remain visible. No official simulator, Android WebView or physical glasses/band testing was performed. Native modal behavior, actual gesture mappings, readability, suspension and battery use remain hardware/runtime acceptance gates. Pairing/device transport is not implemented.
- No changes were staged or committed by this checkpoint; no push, hosted database operation or external deployment was performed. Stop for user review and a separate Live commit.
- Suggested commit: `feat(live): redesign track browsing and gesture-first performance`.

### Checkpoint 5g — Live input support and reference-inspired presentation

- Executed plan `d1f65f33-c3ee-4a58-b120-01c9db727f86`, including the user's reference screenshots and persistent-branding follow-ups. Kept Studio/auth/backend source and the previously staged manual-navigation checkpoint separate; no new changes were staged or committed.
- Added the documented initial body `touch-action: none` opt-in and an app-owned adapter around the public IsolatedControl. Relative horizontal movement adjusts draft BPM or standard duration stops using measured width; bounds never wrap and custom durations are not snapped on pointer down. Nine deterministic unit regressions cover values, geometry, identity/axis handling and cancellation.
- Pointer capture is acquired for recognized movement; cancellation, lost app-owned capture, visibility/pagehide/blur, other-control/keyboard interaction and unmount release tracking. Vertical and secondary-pointer movement do not adjust timing. Drag release/click is suppressed for that sequence, not via timing debounce, while host Select/Enter and Continue remain deliberate confirmation paths.
- Browser tests verify wearable pinch/tap via the documented Select/Enter contract, not a positioned desktop pointer click on a dial. Initial assertions mistakenly compared domain values with the Toolkit-owned selector index; final tests use its accessible domain value text, while exact precision remains unit/Advanced-field tested.
- Applied the references' hierarchy using Toolkit typography and application-owned semantic-token layout: prominent current cue, quiet previous cue, mint upcoming text and timing/tap readouts, top cue count and persistent progress/status above the action rail. Kept display preferences, type-specific modes, long-text scrolling and all discrete alternatives. No replica ruler, new jump-to-cue command or removed Previous/Next/Skip control was added.
- Full original Oculyr wordmark/Live branding remains in the shared header across library, methods, timing/tap/Advanced, settings and missing screens. Performance uses the original derived eye asset for compactness. Both assets remain in the existing public-shell cache; no original artwork was modified.
- Added 12 drag/input browser scenarios and two branding/visual scenarios across both viewports, for 104 accumulated Live checks. Verified logo loading/visibility on every route category, eye/full selection, no accidental drag confirmation, next host Select, time/BPM bounds, cancellation/lifecycle, secondary input, discrete fallback, manual isolation, Back restoration and accessible hierarchy.
- Final `npm run ci`: passed strict typechecks, lint, all 243 unit tests, unchanged coverage thresholds, both production builds, all 104 Live browser checks, all 40 Studio browser checks, nine database-runner safety checks, 237 pgTAP assertions, concurrent-save checks and all 22 local Studio-auth browser checks. Concurrent auth/API-client work now supplies its own tests; the earlier checkpoint's coverage/accessibility blockers are historical, not the final result.
- Coverage in the final suite: 99.47% statements, 98.51% branches, 99.23% functions and 100% lines for the configured shared runtime source. New app-level drag logic has separate unit/browser tests; these percentages are not whole-app coverage.
- Meta's unmodified structure validator initially identified overloaded metadata and a readout expression; simplified semantic roles/readout composition and reran to zero findings. Screenshot review found the old status row below the cue viewport; moved progress/status into the persistent dock and added viewport assertions. A new exact progress-name locator was corrected to allow the Toolkit's percentage-prefixed accessible name without dropping the visibility check.
- Inspected final 600 × 600 and 1000 × 800 performance/branding screenshots and 600 × 600 timing/library screenshots. Existing large raw-chunk Vite warnings and Supabase local-flag deprecation notices remain visible. No validators, dependencies or thresholds were patched.
- Final standalone Live typecheck and official structure validator passed; `git diff --check` passed. `npm run db:stop` stopped only the isolated test stack with volumes preserved. Verified the prior seven-file staged checkpoint remains unchanged; this checkpoint's additions and working-tree refinements remain unstaged.
- No official simulator or physical band/glasses testing was performed. Exact physical gesture mappings, drag coordinates/availability, native-boundary Back, real-world readability and battery/suspension behavior remain hardware acceptance gates. New wearable text-composer workflows are documented as v2-only; no composer SDK/keyboard was added.
- Suggested commit: `feat(live): add continuous timing input and refine reading UI`.
- Stop for user review and explicit continuation; no push, deployment or paid resource was created.

### Checkpoint 5f — Live manual directional cue navigation

- Reviewed current official input/navigation documentation and local Toolkit navigation, controls, layout and validation guidance. Directional input from touchpad/band is documented as standard arrow keys; no direct band/temple event API was invented.
- Removed manual Previous, Next and (per follow-up) Skip buttons. Manual opens with the text ScrollView focused. Logical Left moves back once, Right forward once; two separate Right actions advance twice without special double-swipe timing. Restart, Adjust sync and Exit remain, with global Home/settings unchanged.
- Scoped capture handling to the performance text wrapper and active manual route; ignored modifiers, key repeats and hidden-page input. Up/down and Back remain browser/Toolkit-owned. At the first cue, Left is a no-op; Right beyond the final cue finishes without wrapping; Left from a focused ended text pane recovers the final cue. Automatic modes do not manually advance on text directions.
- Added five input scenarios across both viewports (ten checks) and adapted existing manual workflows to directional input. Covered independent repeat-free actions, held input/modifiers, boundaries/recovery, focus escape and rail isolation, hidden/resume, automatic-mode isolation, mode adjustment, offline playback and accessibility. Tests drive actual arrows and await scroll/focus outcomes rather than assuming one Down reaches a particular rail button.
- Final `npm run test:browser:live`: production build and all 76 checks passed at 600 × 600 and 1000 × 800. `npm run typecheck -w apps/live`, `npm run lint -w apps/live` and Meta's unmodified `validate-app-structure.mjs` passed; `git diff --check` passed. Inspected both manual-performance screenshots with only the three remaining rail actions.
- `npm run ci`: typechecks and lint completed (one warning in concurrently added Studio `AuthScreens.tsx`), all 188 unit tests passed, then coverage failed on concurrent untested API-client work: 65.71% statements, 65.98% branches, 62.59% functions and 70.93% lines. No coverage thresholds/exclusions were changed. Full CI is not green.
- Remaining gates were run separately: `npm run build` passed both apps. The concurrent Studio browser baseline passed 34/40; six axe checks failed on the new `.workspace-mode` banner outside landmarks. No Studio/auth code was changed to repair or hide those separate failures.
- `npm run test:db`: all five wrapper safety tests passed; runtime verification then failed because required local containers became unavailable. The wrapper invoked its fail-closed stop for `oculyr-local`; SQL/lint/concurrency completion was not verified in this run. Concurrent database wrapper/config edits were left untouched; no hosted database operation was performed.
- Existing Live bundle-size warning remains. Browser arrows are not official simulator or physical-device evidence; actual band/touchpad gesture recognition, focus feedback and readability still need hardware validation.
- No Studio/backend/shared-engine source, dependencies, reference packages or validators were authored/modified by this Live checkpoint. No staging, commit, push, deployment or persistent preview was performed.
- Suggested commit: `feat(live): navigate manual cues with directional gestures`.
- Stop for review; coverage, concurrent Studio accessibility and local database prerequisites remain separate blocked gates.

### Checkpoint 5e — Plain text editing and clean header

- Removed the routine save-status and browser/not-synced text from the top bar, including unused styles. Autosave still runs; quota, conflict, corrupt-storage and temporary-workspace alerts/recovery remain visible. Settings retains the local-storage limitation and backup tools.
- Replaced individual cue boxes, add/delete/reorder buttons and the separate plain-text import/Replace cues dialog with one labeled text area. Typing Enter, multiline insertion/paste and deleting newlines update the stored cue array immediately. Blank/trailing lines remain cues; an entirely empty string produces no cues. Soft wrapping does not create cues.
- Added deterministic line reconciliation: unchanged leading/trailing lines retain IDs and both timing overrides; edited middle rows reuse existing metadata in order and extra rows get new IDs/default overrides. Splitting a row keeps its metadata on the first fragment. Whole-document replacement of multiple lines is positional within the changed block, not semantic tracking of moved text.
- Per-line timing remains under a collapsed optional section. Independent mode presets and Song/Speech controls remain unchanged. Studio's stored-data schema and Live source are unchanged.
- Added three unit regressions and updated browser coverage for direct text editing, Enter/Backspace, insertion, empty/blank/trailing lines, 100-line reloads, override preservation, preview and absence of header copy. Browser tests observe nonvisual save state and verify stored data/reloads rather than relying on removed status text.
- `npm run build:studio` and `npm test`: passed, including all 188 unit tests. `npm run ci` passed typechecks/lint and 188 unit tests, then failed required coverage because concurrently added, untracked `packages/api-client/src` is included by `packages/*/src/**/*.ts` without accompanying tests. Reported overall coverage: 65.83% statements, 65.31% branches, 62.59% functions, 71.08% lines. No thresholds, exclusions or other concurrent work were modified to bypass this failure; full CI is not green.
- Ran remaining gates separately: `npm run build`, `npm run test:browser:studio` (40 checks), `npm run test:browser:live` (66 checks) and `npm run test:db` (five wrapper tests, 237 pgTAP assertions and both concurrent-save races) passed. An initial two-case trailing-newline browser failure was a macOS caret-shortcut setup error; explicit caret positioning retained the real Enter/stored-cue/reload assertions and both viewports passed.
- Final `npm run lint`, `git diff --check` and `npm run db:stop`: passed. Inspected desktop/mobile light editor screenshots; local test containers were stopped with volumes preserved. Existing Live chunk-size and Supabase local-flag warnings remain.
- Concurrent API-client/cloud-store/context/store work was left untouched. Authentication/cloud storage is not implemented by this editor checkpoint. No commit, push, deployment or simulator/hardware validation was performed.
- Suggested commit: `refactor(studio): edit tracks as automatically split plain text`.
- Stop for user review; repository-wide coverage remains blocked pending completion of concurrent API-client tests.

### Checkpoint 5d — Studio top-bar navigation

- Removed the left sidebar, its responsive navigation and unused identity/sidebar styles. The library/editor/settings now share a full-width shell; the Oculyr wordmark returns to the library without a document reload.
- Added the Settings cog as the rightmost top-bar action with an accessible name, tooltip, visible keyboard focus and active-page state. Retained New text, theme switching, save/recovery controls and explicit browser-only/not-synced messaging. Mobile branding/actions share a row with status below.
- Updated library navigation in browser tests and added desktop/mobile regression coverage for the icon-only cog, right-side placement, keyboard Tab/Enter access, settings accessibility, browser Back, edit preservation and client-side navigation without reload.
- `npm run ci`: passed strict package/test typechecks, all linters, 185 unit tests and unchanged coverage thresholds, both production builds, 66 unchanged Live browser checks, 38 Studio browser checks, five database-wrapper safety tests, 237 pgTAP assertions and both concurrent-save races. Database execution used only the isolated `oculyr-local` wrapper.
- `npm run db:stop`: passed after validation, preserving local volumes. `git diff --check`: passed. Inspected desktop dark/mobile light library screenshots and mobile settings with visible cog focus.
- Existing Live bundle-size warning and Supabase local-flag deprecation notices remain. Studio persistence is still browser-local; authentication/cloud synchronization and pairing are not implemented by this change.
- No Live/backend source, dependencies or stored-data schemas changed. No commit, push, deployment or hardware/simulator test was performed.
- Suggested commit: `refactor(studio): replace sidebar with top-bar settings`.
- Stop for user review and explicit continuation.

### Checkpoint 5c — Studio library-first cleanup

- Removed Studio's dashboard and setlist page implementations, navigation and unused styles. Root, `/dashboard` and `/setlists` replace-redirect to `/library`; branding and not-found navigation return to the library.
- Kept the library and editor, track creation, Song/Speech timing, preview, search/folders/favourites, local persistence/recovery and workspace settings. Mobile navigation now has two entries. Existing workspace schema and stored setlists remain intact; browser coverage verifies preservation through a track creation/save.
- Updated browser regressions to cover the library-first flow and preserve folder, rehearsal persistence, track CRUD and accessibility checks. Theme contrast measurement waits for actual CSS animations to finish rather than sampling the transition between dark/light backgrounds; no axe rules or thresholds are disabled.
- `npm run ci`: package/test typechecks, lint, all 185 unit tests, coverage thresholds, both production builds and all 66 unchanged Live browser checks passed. Initial Studio run passed 34/36; two theme-transition contrast checks failed and were corrected as described above. The concurrently added database stage was not reached.
- Final `npm run test:browser:studio`: build and all 36 desktop/mobile browser checks passed. Final `npm run typecheck`, `npm run lint` and `git diff --check` passed. Inspected desktop dark and mobile light library screenshots.
- Live source and backend files were not changed by this cleanup. Concurrent edits to root scripts/CI and untracked backend files belong to separate work; database checks were not run for this frontend checkpoint. The existing Live chunk-size warning remains.
- Track persistence remains browser-local, not cloud synchronization. No commit, push, deployment, simulator/hardware testing or persistent development server was started.
- Suggested commit: `refactor(studio): focus workspace on track library and editing`.
- Stop here for user review and explicit continuation.

### Checkpoint 0

- Research: official pages and both local reference revisions listed above inspected.
- `npm run build`: passed for Studio and Live, including `tsc -b`.
- `npm run lint --workspaces --if-present`: passed for both starter apps.
- Unit tests: not available yet; root test script is still a placeholder.
- Supabase integration, Playwright, official simulator, physical hardware: not run.
- Changes: engineering rules, detailed milestone plan, optional mobile expansion guide; no app implementation changes.
- Next: user commits checkpoint 0 and explicitly continues to checkpoint 1.

### Checkpoint 1 — Shared packages, regression tests, and push CI

- Added `@oculyr/shared-types` and `@oculyr/sync`, strict ESM/declaration builds, explicit root tooling, package lint, generated-output exclusions, and a root workspace lockfile update.
- Added 80 real Vitest tests in four suites, including all integer BPM countdown checks, 1,000 delayed-frame clock assertions and 6,000 seeded command-transition invariant checks.
- The wider countdown sweep found a floating-point extra-beat display at 43 BPM; corrected it and added the regression sweep to the committed suite.
- `npm run ci`: passed locally on macOS / Node 26.14.0. Package/test typechecks, all linters, all 80 tests, coverage thresholds, and both production builds passed.
- Coverage: 99.45% statements, 98.38% branches, 100% functions, 100% lines. These figures cover current shared-package runtime source, not the unimplemented product.
- Built public-package Node import smoke checks also passed for selectors, validation, overrides, playback, countdown, mode switching, subscriptions and tap bounds.
- `npm install`: 0 reported vulnerabilities; npm warned about unapproved optional `fsevents` install scripts. No install-script approval was granted.
- Push/PR CI is configured for Ubuntu Node 24/26 but has not yet executed remotely. No external deployment, commit, or push was performed.
- Studio/Live source, backend, authentication, pairing, Playwright, official simulator and physical-hardware testing remain untouched/not implemented in this checkpoint.
- Next: user reviews and commits checkpoint 1. Checkpoint 2 is a separate regression review checkpoint; do not begin Live without explicit continuation.

### Checkpoint 2 — Adversarial regressions and explicit quality checks

- Added 31 tests (111 total across five suites), including all-BPM terminal progress, fractional countdown boundaries, nonzero clock origins, long time cues, timeline lookup versus a linear oracle, cumulative overflow, invalid-command atomicity, inactive preset isolation, immutable snapshots, gapped cue ordering, exact tap duplicate/reset thresholds, and valid/invalid calendar dates.
- Ran the new suite before repairs: six failures demonstrated three defect classes. Fixed terminal cue progress slightly below 100%, sparse-array internal errors, and normalization of invalid calendar dates/24-hour rollover.
- `npm run ci`: passed locally on macOS / Node 26.14.0. All 111 tests, strict package/test checks, lint and both production builds passed.
- Coverage: 99.46% statements, 98.84% branches, 100% functions, 100% lines; thresholds remain unchanged.
- Renamed `.github/workflows/ci.yml` to `.github/workflows/quality-checks.yml` and named the workflow **Typecheck, Lint, Unit Tests and Production Builds**.
- Split checks into explicit parallel TypeScript, ESLint, Node 24/26 Vitest, and separate Studio/Live production-build jobs, plus a fail-closed **Required Quality Checks** aggregate. Test reports and separate app bundles are uploaded as review artifacts, not deployed.
- Parsed workflow YAML, checked trigger/matrix/dependency structure, and executed the aggregate shell assertions against all 256 combinations of success/failure/cancelled/skipped dependency results. All scenarios behaved as required.
- The previous checkpoint's GitHub run was in progress when first inspected; no final remote conclusion was verified. The new workflow configuration has not been pushed or run remotely. Branch-protection settings were not changed.
- No frontend source or unrelated assets were modified; no commit, push, deployment or hardware/simulator test was performed.
- Suggested commit: `test(sync): harden timing regressions and split CI quality checks`.
- Next: user reviews and commits checkpoint 2, then explicitly continues to checkpoint 3 (Live local prototype).

### Checkpoint 3 — Branded Live prototype and browser CI

- Implemented Live with public UI Toolkit 130.33.0 packages, original bundled sample scripts, manual/BPM/time playback, three cue layouts, text preferences, progress/counters, countdown, previous/next/skip, restart, and explicit Home exit. Studio source is unchanged.
- Added a persistent upper-left Oculyr logo-with-text and Live label in a separate layout track. Trimmed/resized derived WebP and favicon assets preserve the originals. Browser checks verify visibility and no overlap at 600 × 600 and 1000 × 800.
- Incorporated user review: global Home Settings only; one Start opens a Count in toggle before Begin; manual Previous/Skip/Next/Restart/Exit versus automatic Pause/Resume/Restart/Exit. Skip moves two cues, Next one. Removed Use BPM/Go manual/Display/Finish from performance.
- Render updates run at 10 Hz while needed; absolute engine time remains authoritative. Starting waits for the active route, and route/visibility/pagehide exits pause safely. Scripts do not fetch individual cues and warm-session offline playback is covered.
- Added 17 Playwright scenarios across two viewports (34 checks), including mode-exclusive buttons, count-in isolation, global settings across scripts, skip boundaries, Home exit, focus restoration, long text, lifecycle, warm offline behaviour, branding and axe accessibility.
- `npm run ci`: passed locally on macOS / Node 26.14.0. All 111 Vitest tests, 34 browser checks, strict typechecks, lint, coverage thresholds, and both production builds passed.
- Official Meta structure validator: passed with zero findings. The standalone full helper remains blocked by its app-local lockfile assumption, as described above; it was not patched or reported as passed.
- Added the named **Playwright - Live Focus, Playback and Accessibility** push/PR job, pinned official validator checkout, Chromium installation, artifact reports, and browser status in Required Quality Checks. This uncommitted workflow revision has not run remotely.
- `npm audit` reported zero vulnerabilities after replacing outdated reference development-tool pins with patched versions. The raw-chunk Vite warning remains visible (~625 KB minified / ~206 KB gzip); no device performance claim is made.
- Production preview reached `http://127.0.0.1:4173/` for user review and was stopped by the user with Ctrl-C. It is not currently running and was not restarted after that request.
- No credentials, original branding assets, Studio source or reference repositories were modified. No commit, push, deployment, official simulator or physical-hardware test was performed.
- Suggested commit: `feat(live): add branded wearable prototype and browser CI`.
- Next: user reviews and commits checkpoint 3, then explicitly continues to checkpoint 4 (timing selectors and tap measurement).

### Checkpoint 4 — Timing, tap measurement and local/offline defaults

- Added bounded horizontal BPM/time controls with discrete alternatives: 1–300 BPM, 1–59 seconds then whole minutes up to the centralized ten-minute maximum. Exact decimal values remain unchanged until the user adjusts them; fractional beats and validated start offsets are supported.
- Added Tap sync with monotonic timestamps from Oculyr Sync, eight-interval averaging, four-tap confirmation, tap counts/stability, reset, explicit out-of-range feedback and manual fine-tuning. No external music/audio synchronization is implied.
- Added distinct Use once and Save default confirmation actions. Local preset parsing, versioning, per-mode preservation, reload, corruption/denied/quota failure handling and clearing temporary overrides on Exit are tested. Only public sample preferences are persisted.
- Added a build-versioned public app-shell worker and offline-status feedback. It never forcibly activates during performance and never caches credentials/private APIs. Cold offline loading after activation and controlled reload passes browser tests; cache API failures and partial installs have unit coverage.
- Replaced immediate timing-phase control removal/focus manipulation with toolkit PageTransition coordination and phase-specific stable action rails. Repeated tap/accessibility checks no longer produce the focus-geometry exception.
- Added validated `PLAYWRIGHT_WORKERS`: four workers locally, two in CI, configurable positive integer. Fourteen unit cases cover defaults, overrides and invalid values.
- Coordinated playback start/pause with committed route layouts and strengthened lifecycle-test preconditions to wait for actual playback/setup screens, not URL changes alone. The Back/pagehide regression passed 20 stress runs across both viewports using four workers.
- Final `npm run ci`: passed locally on macOS / Node 26.14.0, including 150 unit tests in nine files and all 54 browser checks using four workers, strict typechecks, lint and both production builds.
- Shared runtime coverage: 99.46% statements, 98.84% branches, 100% functions and lines. Official Meta structure validation passed. `npm audit` reports zero vulnerabilities.
- Vite retains its raw-chunk warning (~663 KB minified / ~219 KB gzip); no limit was raised or warning hidden. Hardware/simulator validation and the deferred battery-efficiency pass remain unperformed.
- No Studio changes, commits, pushes, external deployment or preview-server restart were made. The revised GitHub workflow has not yet run remotely for this checkpoint.
- Suggested commit: `feat(live): add timing dials tap sync and local defaults`.
- Next: user reviews and commits checkpoint 4 before explicitly continuing to Studio.

### Checkpoint 4a — User-directed Live flow and timing clarity

- Studio work was paused before any Studio files or dependencies changed.
- Implemented select track → sync method, with BPM Set BPM/Tap sync choices, direct time adjustment, and immediate manual lyrics. Removed the obsolete start-confirmation page.
- Continue is visible on the main timing rail and opens lyrics directly; dial select remains an equivalent activation path. Tap Confirm also opens lyrics. Optional count-in/defaults are under Advanced.
- Replaced Decrease/Increase with −10/−1/+1/+10. Explicit steps clamp at bounds. Rounded Live BPM display, numeric entry, tap selection, loaded defaults, saved values and playback presets to whole numbers without rounding fractional beats or decimal durations.
- Moved unexplained numeric fields into labeled Advanced options and explained beats per cue, zero start offset and zero count-in. Added Apply options/Cancel and retained local-only Save default.
- Added persistent Home and cog controls in the header, including offline caching of the cog asset. Home clears temporary state. Added Adjust sync during performance and tested that current-cue identity survives manual-to-time adjustment.
- Updated browser scenarios for the revised flow, including global directional header access, whole-BPM taps, step bounds, visible Continue, labeled fields, persistence, storage failure, offline loading and accessibility.
- `npm run ci`: 159 unit tests and 54 browser checks passed, with typechecks, lint and both production builds. Meta's unmodified structure validator passed. `npm audit` reported zero vulnerabilities.
- The only initial browser failures were intersection-ratio rounding (`0.99999988` versus exactly 1); Continue now has explicit pixel-bound checks with a 0.01 CSS-pixel numerical tolerance, retaining real clipping detection.
- No commit, push, deployment, hardware/simulator test or preview restart was performed. Battery-efficiency optimization remains deferred.
- Suggested commit: `feat(live): streamline sync flow and timing controls`.
- Next: user reviews and commits this Live-only refinement before resuming Studio.

### Checkpoint 5 — Studio dashboard, editing and local workspace

- Implemented branded responsive Studio navigation, dashboard statistics/recents/favourites, library search and folders, setlist management, dark/light themes, and explicit local-only/device-unavailable messaging. Original artwork remains unchanged; Studio uses derived wordmark/favicon assets.
- Added cue editing, multiline paste/import preserving blank and trailing lines, stable-ID drag reorder and keyboard alternatives, duplication/deletion, per-cue overrides, independent mode presets, four-tap measurement, display configuration and Oculyr Sync preview. Preview pauses on visibility loss/page exit and releases its update loop when closed; completed rehearsals populate local recents.
- Added the requested Song versus Speech / text field, editor selection, library labels/filtering, legacy defaulting and strict validation. Classification survives local autosave, reload and duplication without altering timing or cues.
- Added validated immutable local workspace snapshots and a 350 ms debounced latest-state autosave store. Web Locks serialize cooperating tabs; last-read fingerprint checks prevent stale writes. Quota failures preserve in-memory edits with backup/retry; corrupt records are never overwritten by sample/temporary data. Without Web Locks, cross-tab protection remains best effort.
- Added 18 Studio unit regressions and 13 production-browser scenarios across desktop/mobile (26 checks), including storage failures/conflicts, classification migration, long imports/drag reorder, empty documents, keyboard focus, themes and axe checks. Fixed a library heading-level violation found by axe. Froze the tap regression clock so action-processing latency does not contaminate the injected 500 ms intervals; six repeated tap checks passed.
- Final `npm run ci`: passed locally on macOS / Node 26.14.0: strict typechecks, all linters, 177 unit tests, coverage thresholds, both builds, 54 unchanged Live browser checks and 26 Studio browser checks. Shared-package coverage remains 99.46% statements, 98.84% branches, 100% functions/lines; this is not whole-Studio coverage.
- Added a required named Studio browser job to push/PR CI and to the fail-closed aggregate; parsed workflow YAML and verified its suite command/dependency. The uncommitted workflow has not run on GitHub.
- Inspected production dashboard/editor screenshots on desktop and mobile; browser checks found no horizontal page overflow and no axe violations on the exercised screens. Screenshot artifacts remain ignored under `test-results/studio/`.
- `npm audit`: zero vulnerabilities. `git diff --check`: passed. Meta's unmodified Live structure validator: passed. Studio JavaScript is approximately 324 KB minified / 101 KB gzip. The existing Live raw-chunk warning remains visible.
- No Live source, secrets or reference repositories changed. No commit, push, deployment, official simulator or physical-hardware testing was performed. Browser test preview servers stop after testing; no persistent preview was started.
- Authentication, cloud persistence, device pairing and backend security remain unimplemented. Browser storage may be cleared or evicted; export important writing. Backups can be exported; backup import/restore UI is not implemented in this checkpoint.
- Suggested commit: `feat(studio): add dashboard cue editor and content types`.
- Next: Studio was committed/pushed as `6a3dd64`; user-requested Live content-type checkpoint 5a precedes Studio alignment 5b and backend work.

### Checkpoint 5a — Live Song/Speech options and icons

- Implemented the user's final policy, superseding intermediate alternatives: Song has a filled music note and BPM/Manual; Speech has the published filled speech-bubble icon and Manual/Time. Type labels remain visible in track subtitles and use the toolkit's ordinary accessible labels.
- Promoted `textType: 'song' | 'speech'` into shared Script validation. Missing legacy classification defaults to Speech, invalid supplied types are rejected, and no Timed Text value is accepted. Live original samples are explicitly classified; prose/wrapping samples use Speech. Studio source/tests remain unchanged.
- Guarded method selection, preset application and playback creation. Disallowed saved modes fall back to permitted choices without deleting inactive presets. Direct speech BPM URLs return to method selection; the timing route always opens the permitted automatic mode for that type, even with stale defaults. Existing current-cue/lifecycle safeguards are retained.
- Added shared parsing and four Live unit regressions plus six browser scenarios at both viewports (12 checks). Tests cover exact option sets, directional focus, permitted mode switching/current-cue preservation, deep links, stale defaults and preserved presets. Updated existing time-mode scenarios to use speech instead of songs.
- `npm run ci`: typechecks, lint, all 182 unit tests, coverage, both production builds, all 66 Live browser checks and all 26 unchanged Studio browser checks passed locally. Shared coverage: 99.46% statements, 98.85% branches, 100% functions/lines.
- Meta's unmodified structure validator passed; `npm audit` found zero vulnerabilities; `git diff --check` passed. Inspected 600 × 600 screenshots showing the actual music note/speech bubbles and Manual/Time ordering. Accessibility checks pass with no violations on exercised screens. Live's existing raw-chunk warning remains visible.
- Updated the implementation plan and this roadmap with separate Studio follow-up 5b and post-deployment v2 Timed Text: timer icon, SRT imports/manual timestamps and timestamp-driven rendering. No Timed Text code/UI was added.
- Studio remains on its existing Song/Speech / text wording and all three editor timing tabs until the next separate checkpoint. Studio-to-Live synchronization is still unimplemented; Live uses bundled local samples, not Studio's browser workspace.
- No commit, push, deployment, official simulator or physical-hardware testing was performed in this checkpoint. The new changes have not run on remote CI. Test preview servers stop after testing.
- Suggested commit: `feat(live): add song and speech playback options`.
- Next: user committed/pushed Live as `af5e01a`, then explicitly continued to Studio content-type alignment.

### Checkpoint 5b — Studio Song/Speech alignment

- Replaced the combined Speech / text label with Speech in the editor, cards and filters; added music-note/speech-bubble icons to dashboard/library cards, editor context and recent rehearsals. Fresh samples are one Song and two Speech documents; existing explicit user classifications are preserved.
- Studio consumes the shared Script/TextType contract instead of maintaining a separate type definition/parser. New writing defaults to Speech/Manual. Song tabs are BPM/Manual; Speech tabs are Manual/Time. Arrow navigation wraps only among valid tabs; Home/End select the first/last tab with matching focus.
- Cue timing controls expose beat overrides for songs and duration overrides for speeches. Hidden inactive presets and both kinds of cue override are retained, including decimal durations/fractional beats, through type switches, duplication and reload.
- Workspace parsing and mutations normalize disallowed selected modes (Song/Time → BPM; Speech/BPM → Manual). Existing combined Speech / text values already use `speech` and need no destructive migration. The version-1 storage key remains unchanged; opening legacy records does not write to storage or alter document timestamps/version. The next user edit autosaves the normalized selection.
- Preview uses the permitted selected mode. If another tab changes the type/mode during an open preview, the old engine is stopped and a fresh idle preview requires explicit restart rather than continuing disallowed automatic playback.
- Added three model regressions and four production-browser scenarios across desktop/mobile (eight checks), and adapted existing timing/keyboard tests to the allowed tabs. Covered preservation of hidden overrides/presets, legacy mode normalization, non-destructive load, manual preview, cross-tab engine cleanup, icons/filtering, keyboard Home/End and speech accessibility.
- Final `npm run ci` passed locally: strict typechecks, lint, all 185 unit tests, coverage thresholds, both production builds, all 66 unchanged Live browser checks and all 34 Studio browser checks. Shared-package coverage remains 99.46% statements, 98.85% branches, 100% functions/lines.
- `npm audit`: zero vulnerabilities. `git diff --check`: passed. Meta's unmodified structure validator still passes for unchanged Live. Inspected desktop dark dashboard/speech editor and mobile dark speech/light song screenshots; automated layout and axe checks pass on the exercised screens.
- No Live/shared-package source, dependencies, secrets or reference repositories changed. No commit, push, deployment, hardware/simulator testing or persistent preview-server start was performed. Remote CI for these changes remains unverified until the user commits/pushes.
- Limitations remain browser-local storage and no authentication, cloud synchronization or device pairing. Timed Text/SRT/timestamp playback remains roadmap-only after deployment.
- Suggested commit: `feat(studio): align song and speech playback options`.
- Next: user committed/pushed Studio as `18b23b9` and approved execution of database checkpoint 6.

### Checkpoint 6 — Local schema, RLS and atomic persistence

- Added isolated Supabase configuration, two migrations, eight public tables and private pairing/credential tables. Added owner-consistent foreign keys, ordering uniqueness, finite/bounded typed timing, Song/Speech mode constraints, protected metadata and safe Auth profile/preferences bootstrap.
- Added five narrow authenticated RPCs for atomic script/setlist save/delete and device revocation. Saves derive ownership, lock/check versions, bound/validate native JSON types, preserve independent settings and roll back on failure. Script deletion also compacts setlist order and increments affected list versions.
- Reviewed explicit grants, RLS and security-definer functions/search paths. Ordinary clients cannot directly mutate script/cue/setlist collections, issue devices, forge server status, transfer ownership or read pairing/credential digests.
- Added three rollback-isolated pgTAP suites with 237 assertions and two deterministic concurrent-write regressions. Covered anonymous/cross-owner denial, forged references, payload/type/numeric boundaries, stale saves/deletes, stable ordering/overrides, rollback, cascades, revocation and signup metadata.
- Added five Node safety checks and credential-redacting local-only wrappers. Hosted cache isolation fixed an unavailable PostgREST image selection after linking. Added actual host-level network checks because Docker Desktop's VM mapping was not a reliable indicator of localhost exposure.
- On explicit user request, configured Docker Desktop to localhost-only binding, restarted it, and stopped/deleted the three `phase_3` containers. Their images and volumes were preserved. No other containers were deleted.
- Final `npm run ci` passed with the hardened runtime: typechecks, lint, 185 Vitest tests, unchanged shared coverage thresholds, both builds, 66 Live and 36 Studio browser checks, five wrapper checks, clean local migration/reset, SQL lint, 237 pgTAP assertions and both concurrency races. Local API/DB were reachable on loopback and refused connections through all 21 non-loopback host interface addresses before/after reset.
- `npm audit`: zero vulnerabilities. `git diff --check`: passed. Existing Live bundle-size warning and Supabase 3.5.0's explicit-local-flag deprecation notices remain visible. Remote GitHub database CI has not yet been verified.
- No frontend changes were authored by this backend checkpoint. Concurrent user-directed Studio cleanup was left untouched/separate and is included in the current passing browser baseline. No secrets/private environment files were printed or added to source.
- The hosted project is linked at the user's request but no migrations or data writes were applied there. Authentication UI, cloud repository adapters, actual pairing/exchange endpoints, rate limiting and device transport remain unimplemented.
- Test Supabase containers were stopped after validation; local volumes and the dedicated network remain for future tests. No code commit, push, paid resource or deployment was performed.
- Suggested commit: `feat(db): add ownership schema RLS and atomic persistence`.
- Next: user committed/pushed database checkpoint 6 as `46261f0` and approved Studio checkpoint 7. Hosted migration application remains a separate approval.

### Checkpoint 7 — Studio authentication and cloud persistence

- Implemented branded signup/login, confirmation/resend, PKCE callbacks, recovery/password update, account profile/preferences, verified protected routes and logout. Preserved the current full-width library/editor/settings and single multiline editor; no dashboard, setlist UI, Live pairing or Timed Text was introduced.
- Added account-scoped API repository/store with strict row mapping, deterministic paginated reads, bounded consistency retries, per-document acknowledged versions, serialized/coalesced saves, conflict freeze, export/retry and safe lost-response handling. Existing local writing stays separately accessible and is not uploaded or relabeled as account data.
- Added cancellation/identity-generation guards and last-server-verified-token access for data clients. Reviewed token-refresh races, initial identity verification, async save acknowledgements, logout/account changes, memory-only session storage and private-state cleanup. Added a regression proving a pending refreshed token is not handed to data requests before verification.
- Added 46 unit regressions in the API-client/Studio Auth/cloud suites, plus 11 real production-browser scenarios across desktop/mobile (22 checks). Covered actual signup/confirmation/replay/recovery/login, two-user route/direct-RPC denial, account profile/theme persistence, server conflicts, offline retry/backup, external logout, invalid expired-session refresh, folder/delete/duplicate operations, 1,201-cue pagination/preview and keyboard/axe/layout checks.
- Enabled local confirmation email/Mailpit and exact local callbacks only. Tests used only generated local users/public configuration; no hosted test users, emails, secrets or remote migrations. Disabled Auth traces/video/automatic failure screenshots, sanitized credential-sensitive helpers and checked generated credentials were absent from the bundle.
- Added a named required Auth/cloud CI job, dedicated production build/configuration and local-only runner. Added serial database/Studio-preview lifecycle locks after simultaneous independent validation initially caused a killed database connection and a Vite preview conflict. Those failures were not bypassed; the final full run passes with all checks still required.
- Final `npm run ci` validation snapshot passed: strict typechecks, all linters, 243 unit tests, both production builds, 104 Live checks, 40 local Studio checks, 22 real Auth/cloud checks, nine runner/network/lock checks, clean local migrations/SQL lint, 237 pgTAP assertions and both concurrent-save races. Concurrent Live refinements contribute to that tested baseline; no Live source changes were authored by this Studio checkpoint.
- Configured package-runtime coverage: 99.47% statements, 98.51% branches, 99.23% functions and 100% lines; thresholds are unchanged and these are not whole-app coverage figures. `npm audit`: zero vulnerabilities. Final `git diff --check` on Studio/API-client/shared-tooling/docs paths passed. Auth job/dependency YAML was parsed and verified; remote GitHub execution remains unverified until the user commits/pushes.
- After the passing full-CI snapshot, independent Live edits continued. The last whole-tree whitespace check found trailing whitespace in `apps/live/src/Performance.tsx`; it was left untouched. Those newer Live edits were not revalidated by this Studio checkpoint and must remain in their separate review/commit boundary.
- Inspected mobile sign-in, desktop cloud editor and mobile cloud editor production screenshots; exercised screens have no axe violations or horizontal page overflow. Screenshots contain only local test account/data. Auth/local preview servers and local services stopped at the end.
- Both apps retain visible large-chunk Vite warnings; no bundle threshold was raised. Supabase's explicit-local-flag deprecation notice remains. No hardware/simulator or hosted deployment validation was performed.
- Limits: no automatic local import/merge/backup restore, no offline cloud-content persistence, no working device pairing/transport, and no hosted schema/Auth callback setup. Cloud content pending at logout/session invalidation must not be assumed saved; export before leaving with save errors. The hosted project remains linked but unmigrated.
- Suggested commit: `feat(studio): add authenticated cloud library and account flows`.
- Stop for the user's Studio checkpoint commit. No commit, push, hosted migration/configuration change, external deployment or paid resource was performed by this run.

### Live refinement — Synchronization, contextual help and explicit confirmation

- Replaced the sync-method list with a horizontal Toolkit Pager: track context, centered mode icon/name/value, directional chevrons and mint/gray page dots. Songs retain BPM/Manual and speeches Manual/Time; the two-dot count reflects the permitted choices, not the mockup's three positions. Independent presets and current-cue adjustment remain intact.
- Library neighbors now have quiet, noninteractive track-preview surfaces with content-type icons rather than bare text. The position label is only `1/3`, `2/3`, etc. Existing vertical browsing, Home/settings navigation and separate performance controls remain preserved.
- The user's later request supersedes the earlier always-visible guides: removed gesture hints and advanced-field explanations from normal views. A global question-mark button opens help for the library, synchronization, BPM setup, timing dial, tap sync, advanced/options, reading, performance controls, display settings and unavailable pages. Labels, timing values, validation and range feedback remain visible.
- Help uses a browser-native modal presenter with Toolkit Panel/text/actions. Native modal focus/inertness and Escape cancellation keep background controls out of interaction; Close help returns focus to the question mark without adding route history. Opening reading help pauses playback, and dismissal never silently resumes.
- Added circular checkmark actions for BPM/duration confirmation and tap-result confirmation. Adjusting the value alone does not launch playback; the existing explicit select/confirmation paths remain single-action. Advanced settings and local-only saved defaults are unchanged.
- Registered the selected mode's public root ref with the public route-transition completion callback, so returning from settings reliably restores the selected sync page/control without timer-based focus workarounds.
- Added library, synchronization and contextual-help browser regressions, including all help topics, advanced timing context, directional access, native modal focus/Escape, exact applied BPM, paused playback, mode boundaries, preserved presets, history, reduced motion, layout and axe checks. The focused help/synchronization scenarios also passed two repetitions at both viewports (28 checks).
- Final accumulated command chain passed `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run build`, the complete Live Playwright suite, `npm run test:browser:studio`, `npm run test:db` and `npm run test:browser:studio:auth`: 243 unit tests, 128 Live checks, 40 Studio checks, 22 Auth/cloud checks, nine database-runner checks, clean SQL lint and 237 SQL assertions. Runtime statement/line coverage is 99.47%/100%; existing thresholds remain unchanged.
- Another Live preview conflicted with the normal root CI invocation. The final Live run used the same test directory/projects against a production-build snapshot on loopback port 4274 via ignored `test-results/oz-help-01a2490c.config.ts`; all 128 checks ran, with no server reuse, skipped tests or lock bypass. Final reports/screenshots are under `test-results/oz-help-01a2490c-results/` and `playwright-report/oz-help-01a2490c/`.
- Meta's unmodified structure validator passed. Inspected final 600 × 600 library, synchronization, checkmark confirmation and modal-help screenshots, plus desktop help. Both production builds retain visible large-chunk warnings. This is browser evidence only: official simulator, physical glasses and Android WebView modal/gesture behavior remain unverified.
- No Studio/shared/backend source was authored by this refinement; hosted migrations remain unapplied. No commit, push or deployment was performed. Stop for review and a separate Live commit.
- Suggested commit: `feat(live): add contextual help and explicit timing confirmation`.

### Live timing presentation — Screenshot alignment (integration validation blocked)

- Split the primary mint numeric value from its BPM unit and use compact duration notation (`5s`, `1.235s`, `5min`) while retaining full accessible value names. TEMPO, CUE DURATION and TAP SYNC remain compact semantic page headings; action guidance stays in contextual help. Existing circular confirmation and Options remain; mockup footer instructions were not restored.
- Added a read-only scale of nearby permitted stops, with major/minor ticks and a mint current-value marker. Stops beyond the valid boundaries are omitted visually; custom decimal durations retain their true value and correct lower/upper neighbors. The published Toolkit IsolatedControl has no ruler renderer, so its supported slider remains the actual keyboard/drag input. No Toolkit internals or dependencies were patched to synthesize a ruler-skinned control.
- Added eight accepted-tap markers, a cumulative measured-tap count and stability feedback. Rejected duplicate taps do not fill markers, the display saturates at eight recent markers without claiming all taps were used in the average, reset clears the display, and valid confirmation still starts at four accepted taps rather than eight. The Sync measurement/validation engine and independent presets are unchanged.
- Timing content uses its measured available height rather than a device-size constant. A callback-ref/ResizeObserver lifecycle follows the actual incoming page element through dial, tap and Advanced transitions; observers are disconnected on replacement/unmount. Advanced remains intentionally scrollable.
- Added four dual-viewport presentation scenarios (eight checks) covering numeric/unit hierarchy, visible titles/scales/actions, finite bounds, decimal precision/neighbors, duplicate rejection, four-tap readiness, five-tap 96 BPM, window saturation and reset. Updated the existing tap-text assertion without relaxing behavior or coverage.
- `npm run lint -w apps/live`, `npm run build:live` and `npm run test:browser -w apps/live -- timing-presentation.spec.ts timing.spec.ts drag.spec.ts` pass: 56 timing/drag checks at 600 × 600 and 1000 × 800. Meta's unmodified structure validator and `git diff --check` pass. Inspected BPM, duration and tap screenshots under `test-results/live/timing-presentation-*/`, including duration centering after returning from Advanced.
- Latest full `npm run ci` attempt passed strict checks, lint, 243 unit tests (99.47% statement/100% line runtime coverage) and both production builds, then stopped at 138/150 Live checks. The remaining 12 failures exercise performance status visibility, Manual/menu/Restart focus, performance heading semantics and duplicate primary focus targets in concurrent performance work. All timing-presentation scenarios passed in that combined run. The combined Live checkpoint remains blocked; focused timing success is not a full-CI success claim.
- Ran the remaining accumulated commands explicitly: `npm run test:browser:studio` passed 40 checks, `npm run test:db` passed nine runner checks, SQL lint, 237 SQL assertions and both concurrency checks, and `npm run test:browser:studio:auth` passed 22 checks. Local database services were stopped by the wrappers afterward. No hosted migration/data changes or private configuration reads occurred.
- No Studio/shared/backend source was modified by this timing task, and concurrent Live work was preserved. No staging, commit, push or deployment was performed. Existing large-chunk and Supabase explicit-local deprecation warnings remain visible. Browser evidence does not verify the official simulator, physical glasses or Android WebView input.
- Suggested commit after integration is clean: `feat(live): refine tempo duration and tap presentation`.

### Checkpoint 8 — Connect backend and shared client

- Implemented local `connect`/`connect-account` Edge Functions, a new service-only SQL migration, memory-only pairing/device/account clients, strict response mapping, durable budgets and complete-script/default-update operations. No Studio or Live frontend integration was authored by this checkpoint.
- Followed the user's execution-time approval to omit setlists and preserve the parallel retirement migration/shared-code changes. No obsolete table/API was recreated. New Connect transactions are in migration 003; the separately authored retirement remains migration 004.
- Tested single-use proof/code approval and exchange, metadata state truthfulness, credential rotation/revocation, ownership and failed-attempt accounting. Eight Connect concurrency scenarios observe actual PostgreSQL lock waits: competing approval, exchange, rotation, revoke/access, expiry after waiting, coherent parent/cue download, stale default writes and budget contention. The existing script-save race also passes.
- Added real local Edge Runtime/Auth/Postgres HTTP validation using two unrelated confirmed accounts, an unconfirmed account, a pre-expired proof fixture and the compiled shared client. Covered 1,201-cue complete downloads, blanks/overrides, owner/system-field rejection, stale/default-mode guards, direct privileged-RPC denial, CORS/null origins, streamed oversize input, proof replay, rotation-resistant quotas, spoofed source headers and revocation without claiming downloaded data erasure.
- `npm run ci` passed on the combined tree: strict TypeScript/Deno checks, all linters, 282 unit tests, both production builds, 158 Live checks, 40 local Studio checks, 22 Auth/cloud checks, nine database-runner checks, 272 SQL assertions, nine SQL races, four Connect runner refusals and four Deno tests (three pure/boundary tests plus one real HTTP test with three steps). Package-runtime coverage is 98.07% statements, 97% branches, 96.71% functions and 99.72% lines; thresholds are unchanged.
- Added required Connect CI, pinned Deno 2.9.0 and frozen SDK locks, and verified the parsed YAML's dependency/result gate. The concurrent pushed commit `2a6a4c0` included Connect source together with setlist cleanup. Its [GitHub run](https://github.com/aadar-gupta/oculyr/actions/runs/47719863354) completed successfully. This run did not create, stage, amend, push or split that commit; its history was left intact. This final protocol/evidence handoff is a documentation-only follow-up.
- Runtime checks verified loopback availability and refusal through all 22 enumerated non-loopback host interfaces for the published local test services. Edge/inspector publication is checked when present. This is host evidence, not a second-device LAN test. Test services were stopped and generated secrets/fixtures were cleaned up.
- Limits: hosted Connect migration/functions were not deployed by this run; Studio management and Live pairing UI remain checkpoints 9/10. Conservative shared source attribution, in-memory-only credentials/re-pairing after loss, production ingress/cost tuning, independent security/load review and physical/simulator validation remain explicit release considerations. Existing Vite chunk and Supabase explicit-local deprecation warnings remain visible.
- Stop here; do not begin frontend integration automatically. Suggested documentation follow-up commit: `docs(connect): record pairing protocol and checkpoint evidence`.

### Checkpoint 9 — Studio Connect approval and device management

- Replaced the Settings placeholder with verified-account code lookup/review/approval, truthful pending/paired/expired/revoked metadata and server last-seen dates, explicit Refresh/Load more, trimmed-name edits and confirmed revocation. Local workspaces show a cloud-account requirement without sending Connect requests. Dashboard/setlists remain retired.
- Added a separate account/generation-bound memory controller, single-flight operations, candidate dismissal/expiry, shared request cooldowns, safe fixed errors, stale-metadata labels and uncertain-mutation reconciliation. Logout/disposal clears private state, closes/aborts the client and ignores late responses. No device metadata, proofs or credentials are written to workspace storage.
- Extended the shared account client to await the existing last-server-verified token getter while retaining synchronous callers. Server authentication and gateway JWT verification remain unchanged. Exposed only `Retry-After` through the existing exact-origin CORS policy so browser cooldowns match the server; no migration or quota change.
- Reused generated mode-0600 runtime configuration and process cleanup between the Connect and Auth runners. Added a secure-file lifecycle test, retained local-only target refusal/lock/network checks and added credential-scanned Auth reports plus redacted command output. Server keys/HMAC configuration never enter Vite. The existing required Auth CI job now includes Studio Connect management.
- Added nine Studio controller regressions and one shared-client regression covering expiry, cooldown, pagination/deduplication, duplicate activation, serialized reads/mutations, safe errors, delayed verified-token acquisition and disposal/late-result suppression. Added three real-backend browser scenarios at desktop/mobile (six new checks): explicit review/cancel/approve, test-device exchange, name/status/last-seen, cross-owner approval/revocation denial, consumed/expired codes, persisted revocation and subsequent device denial, exact CORS-visible server cooldowns, offline metadata and delayed-response logout.
- Native review-dialog focus restoration is explicit because a disabled lookup trigger is not reliably restored by the browser. Escape/Enter, dark/light axe checks and narrow-layout assertions pass. Removed background-color button transitions that briefly combined old light surfaces with new dark-theme text. Browser test clocks use the current injected wall-clock function consistently; no timing or accessibility assertions were skipped.
- Intermediate runs caught and fixed focus restoration, theme-test assumptions, transient theme contrast, test-clock mismatch and diagnostic-helper lint failures. One intermediate test-device initiation returned a network/unavailable error; no automatic mutation replay was added. Final focused and complete accumulated runs passed.
- Final `npm run ci` passed: strict package/app/test/Deno checks, all linters, 292 unit tests, unchanged package coverage thresholds, both production builds, 158 Live checks, 40 local Studio checks, 28 real Auth/cloud/Connect checks, nine database-runner checks, SQL lint, 272 SQL assertions, nine SQL concurrency scenarios, four Connect target refusals, the secure-runtime-file test and four Deno tests with three real-HTTP steps. Selected JUnit reports contain zero failed, errored or skipped cases. Package-runtime coverage remains 98.07% statements, 97% branches, 96.71% functions and 99.72% lines; these are not whole-Studio coverage figures.
- Meta's unmodified structure validator passed for unchanged Live; `git diff --check` passed. Local test containers and previews stopped, and generated runtime configuration was removed. Existing Vite large-chunk warnings and Supabase explicit-local-flag deprecation warnings remain visible.
- Limits: status is not online presence, revocation cannot erase offline downloads, the conservative ten-requests-per-account/minute budget can require waiting, and a network failure is not proof a mutation failed. Hosted Connect remains undeployed by this work; hosted integration, official simulator and physical-device behavior are unverified. Live still uses its existing local prototype until checkpoint 10. New GitHub CI execution remains unverified until the user commits/pushes.
- No Live source, dependency versions, hosted resources or reference repositories changed. No staging, commit or push was performed. Stop for checkpoint review/commit; do not start Live integration automatically.
- Suggested commit: `feat(studio): add Connect approval and device management`.

### Checkpoint 10a — One-text session handoff backend and shared clients

- Followed the approved replacement of persistent device integration with session-only transfer. Studio remains the source of saved text/settings; a receiver is authorized for exactly one immutable saved snapshot, not the library. The user committed/pushed checkpoint 9 as `b9c6d9e` before this work. Both frontend trees remain unchanged, including their current legacy/demo UI.
- Added migration `20261207000100_session_handoffs.sql`: private RLS-enabled expiring requests, separately committed durable quotas and four empty-search-path, service-only RPCs for creation, account attachment/cancellation and proof receive operations. Attach derives the verified owner, locks/checks the saved script version, copies all cues/settings and rechecks expiry after locks. Consume atomically returns once and clears payload/code/proof authority. Cancellation prevents undelivered text retrieval; oversized snapshots fail before the handoff becomes ready.
- Added only narrow `/handoffs` operations within the existing proof and verified-account Edge Function boundaries. Gateway account JWT verification, Auth checks, exact-origin CORS, body/response bounds, deadlines, no-store and no forwarded-IP trust remain. Handoff codes/budgets are purpose-separated from the temporary legacy protocol. Receiver request quota is 60/minute, leaving consume/cancel headroom after two-second polling; legacy limits are unchanged.
- Added memory-only sender/receiver clients, QR locator validation, bounded serialized polling, cancellation/abort/late-result protection, non-replayable consume and `LoadedSession.end()` reference cleanup. Reused owner-bound verified-token and cryptographic/wait helpers rather than duplicating their authority logic. There is no device credential, owner-wide receiver endpoint, storage adapter or cloud write-back in the new flow.
- Added ten unit scenarios, 55 SQL assertions and six deterministic lock-observed races: competing attach, competing consume, sender cancel versus consume, immutable parent/cue snapshot during a Studio save, consume expiry after its lock wait and attach expiry after a saved-script lock wait. Existing security and legacy races remain required.
- Added real local Edge/Auth/Postgres tests using compiled client JavaScript, two isolated users and an expired fixture. Covered 1,201 cues/blank pauses/fractional and independent settings/display preferences, later Studio edits, foreign-script/owner denial, consumed and cancelled requests, no device issuance, competing HTTP consumers, local end cleanup, lost consume responses without replay, direct RPC denial, payload/origin limits, failed-guess quotas and spoofed-source limits. No mocks substitute for this integration gate.
- Updated the explicit staged function roster and required existing Connect CI job, retaining frozen Deno checks, loopback/network guards, secret-file cleanup and credential-scanned reports. Intermediate checks caught a missing cue-ID test fixture and missing explicit Deno fetch-adapter parameter types; both were fixed without bypassing checks.
- Final `npm run ci` passed: all strict package/app/test/Deno checks and lint, 302 unit tests, both production builds, 158 unchanged Live browser checks, 40 local Studio checks, 28 real Auth/cloud/legacy-device browser checks, nine database-runner checks, SQL lint, 327 SQL assertions, 15 SQL concurrency checks, four target refusals, one runtime-file safety check and six Deno tests with six HTTP substeps. Selected JUnit reports contain zero failed/errored/skipped cases.
- Package-runtime coverage: 98.12% statements, 96.67% branches, 96.82% functions and 99.62% lines; existing floors remain unchanged. Meta's official unmodified structure validator passes for unchanged Live. `git diff --check` passes. Existing Vite chunk-size and Supabase explicit-local-flag deprecation warnings remain visible.
- Limits: no new QR scanner/sender/receive/player/End session screen is implemented yet. Shared `end()` only drops its owned snapshot reference; the future Live UI must also stop/drop engines and drafts. No secure-memory-erasure, remote offline recall, physical QR, hardware/simulator, load/security-audit or hosted-deployment claim is made. Expiry rejects access immediately; deletion is bounded traffic-driven cleanup, not a scheduled retention guarantee. Lost/uncertain consumption needs a new handoff.
- Updated the engineering rules and roadmap to stop the old persistent Live integration direction. Transitional device code remains tested until 10b/10c replace the frontends and 10d explicitly retires it. No dependency versions, frontend source, hosted resources or reference checkouts changed. Local test services and generated runtime secrets were cleaned up. No staging, commit or push was performed; new remote CI remains unverified until the user pushes.
- Stop here for review/commit. Next is Studio-only session sending, checkpoint 10b. Suggested commit: `feat(connect): add single-use one-text session handoffs`.

### Checkpoint 10b — Studio one-text session sending UI

- Verified the user's 10a commit/push as `c88384d`. Followed the request to implement the UIs one at a time: Studio only in this checkpoint; no Live, backend, shared package or dependency changes.
- Replaced device management with a Send to Live Settings panel and cloud-editor entry point. Users choose a saved text, enter a session code/paste a validated QR locator or optionally scan in a supporting browser, review exact saved metadata/settings in a native dialog, and explicitly Send. Local mode does not upload writing or issue handoff requests.
- Added `CloudStore.savedScript(id)` and regressions proving acknowledged versions are used even when optimistic counters differ after an edit/revert. Dirty, loading, missing, conflicting or changed saved records block/invalidate review; sending rechecks the captured record and the server catches other-tab version changes. A successful `flush()` return alone is never treated as proof of save success.
- Added an account/epoch-bound handoff store with serialized lookup/send/cancel, request-ID binding for QR input, local expiry, account cooldowns, safe fixed errors, offered/unknown/cancelled/unavailable receipts and no automatic mutation replay. Unknown send outcomes retain a cancellation target. Receipts explicitly do not track live playback/delivery, and cancellation cannot recall already delivered/offline text.
- Account clients/source subscriptions are effect-owned rather than constructor side effects. Strict Mode teardown/restart gets a fresh client/lifetime; lifecycle generations reject both late old payloads and old auth errors without restoring private state or invalidating the new session. Logout/account disposal clears reviews/receipts and closes requests.
- Added native-browser QR camera plumbing without dependencies: explicit start/stop, secure-context/API checks, local-only bounded serialized decoding, manual/paste fallback, no following arbitrary URLs, and no automatic lookup/send after recognition. Media tracks/timers are released on recognition, stop, hidden/pagehide, navigation/logout/disposal and late permission completion. Browser tests use camera/decoder fixtures only for lifecycle behavior; no real camera or glasses recognition claim is made.
- Rechecked official Meta documentation after the user's requested default Live square/camera scanner. The published build guide lists camera as unsupported inside glasses web apps. That Live-only UI remains next, with browser feature detection and a camera-free glasses fallback; native installation QR recognition is not a camera SDK. The existing public request locator is not permission to consume a different receiver's private proof.
- Removed obsolete Studio device controller/context/panel and their nine unit/three dual-viewport browser scenarios as an explicit feature replacement, not skipped checks. Added 13 handoff-controller, seven scanner and two acknowledged-save unit scenarios; six dual-viewport real local session scenarios replace the removed device UI scenarios. Legacy backend/shared security tests remain untouched and required until 10d.
- Real Auth/Edge/Postgres browser coverage verifies a complete 1,201-cue snapshot with blank pauses, 93 BPM/fractional beats, preserved inactive time settings and display settings; review/cancel without sending; explicit send/receive via the in-memory test receiver; unrelated-account denial; pending cancellation after a genuinely completed-but-lost attach response; dirty drafts, other-tab versions, expiry/cooldowns; late lookup/logout and local-mode separation. Optional camera plumbing is tested against the same real backend, not as a substitute for authorization tests.
- Intermediate checks caught a NodeNext import extension, ambiguous BPM test locator, simulated-clock foreground recheck and narrowed configuration capture in the deferred factory. Corrected all without weakening security, quotas, assertions, coverage floors or required suites. Test fixture setup waits only on definite pre-operation 429s rather than raising production limits or replaying uncertain operations.
- Full `npm run ci` passed: strict types/lint, 315 unit tests, both production builds, 158 unchanged Live checks, 40 local Studio checks, 34 real Auth/cloud/session browser checks, nine DB-runner checks, SQL lint, 327 SQL assertions, 15 lock-observed races, four Connect target refusals, one runtime-file safety check and six Deno tests with six HTTP substeps. The real Studio gate passed again after switching native-dialog evidence from full-page stitching to actual viewport screenshots. Selected JUnit reports have zero failed/errored/skipped cases.
- Package coverage remains 98.12% statements, 96.67% branches, 96.82% functions and 99.62% lines; this is shared-package runtime coverage, not whole-Studio coverage. Meta's unmodified structure validator passes for unchanged Live. Desktop/mobile review screenshots were inspected, with the native dialog/actions fully visible; keyboard Escape/Enter/focus, dark/light axe checks and narrow-layout checks pass. Existing Vite chunk-size and Supabase explicit-local deprecation warnings remain visible.
- Updated required Auth CI naming/wiring and engineering/implementation guidance. Test services/previews stopped and generated secrets cleaned up. No staging, commit, push, hosted migration/function deployment or hardware/simulator verification was performed. New remote CI is unverified until push.
- Stop for the user's Studio review/commit. Live still shows its unchanged sample browser; do not claim the square receive/scanner or End session UI exists yet. Suggested commit: `feat(studio): send one saved text to a Live session`.

### QR1 — Studio-issued single-use QR offer foundation

- Verified Studio's receiver-first sender was committed/pushed as `a91a8b2`, then followed the user's explicit choice of Studio-generated QR → independent Live scanner for supporting phone/desktop browsers. The approved corrected plan is `7b52d341-7aea-46c8-b7ab-9b9a8a9920ba`. Implemented only its backend/shared foundation; both frontend trees remain unchanged and no visible QR generator/scanner has been added.
- Added migration `20261207000200_session_offers.sql`: RLS-enabled private offer storage, private metadata projection and four empty-search-path, service-only RPCs for issue, owner status/cancel, one-time claim and separately committed quotas. Issuance freezes one verified owner's exact saved text/version, all cues and independent settings under parent locking. Later edits do not alter the snapshot.
- The new `oculyr-text:1` payload deliberately carries a one-snapshot bearer capability, unlike the old public `oculyr-session:1` locator. The SDK generates 256 random bits, uses a recognizable `oculyr_claim_v1_` prefix and submits only a purpose-separated digest during creation. Only the intended explicit QR-payload getter reveals the capability for future local rendering. JSON serialization, owner metadata and safe issue errors do not expose it.
- Anyone copying the QR can claim first before expiry/cancellation. Claim locks/rechecks ID, digest and expiry, returns one complete snapshot and atomically clears stored payload/digest. No device row, account token, library grant, continuing credential or cloud write-back is issued. Client claiming is non-replayable after failure/uncertainty, ignores late results after close and releases owned references through local session end.
- Owner status/cancel are metadata-only and require the verified owner; cancellation returns the actual terminal state, including claimed/expired rather than pretending offline text was recalled. `OfferIssueError` retains only a safe attempted offer UUID so uncertain creation can be inspected/cancelled without recovering its lost secret. Local disposal/hiding is explicitly not cancellation.
- Kept existing gateway JWT/Auth verification, strict body schemas, exact-origin CORS, no-store, request/response bounds, deadlines and no forwarded-IP trust. New offer quotas are independent of old protocols. Atomic admission bounds ready snapshots to five per owner and 100 globally. A new capacity SQLSTATE maps to safe 429/Retry-After; no role/table read privilege was widened.
- Added private QR-capability expiry/disposal/timer cleanup and closed-issuer/receiver guards. Extended shared local command redaction and plaintext protected-report checks to full/partial claim tokens with a Node safety regression. No actual QR image is generated or captured by this phase. Encoded/compressed browser-report hardening and prohibition of QR-bearing screenshot/trace/video capture remain mandatory before QR2 displays real secrets.
- Added ten client unit scenarios, 62 SQL assertions and seven deterministic lock-observed offer races. Covered coherent Studio snapshot issuance, competing claims, claim/cancel in both lock orders, expiry after waiting, stale reviewed versions after waiting, concurrent admission capacity, authorization/RLS/private helpers, invalid inputs, replay, payload bounds, cleanup and account cascades.
- Added a strict Edge boundary scenario plus real local Auth/Edge/Postgres issuance/claim/status/cancel tests using compiled clients and two isolated users. Verified 1,201 cues/blank pauses, fractional and inactive timing/display settings, immutable saved versions, exact foreign-owner/stale denial, no device enrollment via authenticated-owner reads, public/legacy token separation, expired fixture denial, competing independent HTTP scanners, real lost replies without replay, uncertainty reconciliation, capacity freeing and durable failed-attempt/source-spoof quotas.
- Intermediate validation caught an optimizer-removable local-erasure assignment and a test using the Auth admin client for a direct data-table count without an applicable read grant. Removed the misleading assignment and used the existing authenticated-owner grant; no lint rule, assertion, coverage floor, role privilege or quota was weakened.
- Full `npm run ci` passed: strict package/app/test/Deno types and lint, 325 unit tests, both production builds, 158 unchanged Live checks, 40 local Studio checks, 34 unchanged Auth/cloud/receiver-code UI checks, nine DB-runner checks, SQL lint, 389 SQL assertions, 22 concurrency checks, four Connect target refusals plus runtime-file/redaction safety tests, and eight Deno tests with nine HTTP substeps. Selected JUnit reports contain zero failed/errored/skipped cases.
- Package-runtime coverage: 97.98% statements, 96.23% branches, 96.84% functions and 99.66% lines; existing floors are unchanged. Meta's unmodified Live structure validator and `git diff --check` pass. Existing Vite chunk-size and Supabase explicit-local deprecation warnings remain visible.
- Limits: actual QR rendering/encode-decode interoperability, Studio Generate session QR controls, Live square camera scanner/player/End session and rich QR-bearing browser-artifact safety are upcoming frontend work, not verified by these HTTP tests. Glasses web-app camera access remains documented as unsupported. No hardware/simulator, load/security-audit or hosted-deployment claim is made. Expiry denies access immediately; deletion remains traffic-driven and local reference disposal is not forensic erasure.
- Updated engineering rules and the roadmap to distinguish the new approved bearer-QR contract from the superseded public locator. Receiver-first and device paths remain tested temporarily until replacement and explicit retirement. No frontend source, dependency versions/locks, hosted resources or reference checkouts changed. Test services and generated runtime secrets were cleaned up; no staging, commit or push occurred. New remote CI is unverified until the user pushes.
- Stop for this foundation's review/commit. Next is the actual Studio QR generator UI, then the separate Live scanner/player. Suggested commit: `feat(connect): add Studio-issued single-use QR offers`.

### QR2 — Studio saved-text session QR generator (accumulated Live CI blocked)

- Verified the user's QR1 commit/push as `06beb5e` and a clean `main...origin/main` baseline. Implemented only Studio and its test/report infrastructure; no Live frontend/test, backend migration/function, shared-client/domain source or reference checkout changes.
- Cloud editors now have Generate session QR, preselecting the text in Settings without placing content/authority in the URL. Review shows the acknowledged saved title/type/version, complete text, selected timing, independent presets and display settings. Dirty/loading/conflicting or changed records block/invalidate review; issuance rechecks the saved object and the server rejects other-tab version races. No implicit save or automatic issuance.
- Replaced the old receiver-code sender/controller/camera UI with an account/epoch-bound `OfferStore`. It preserves single-flight operations, safe errors, cooldowns, Strict Mode restarts and stale-account suppression. Local mode never generates/uploads a QR. The new controller stores only safe receipt metadata in public snapshots and keeps capability objects private.
- Pinned local encoder `qrcode@1.5.4` with `@types/qrcode@1.5.6`; independent test decoder `jsqr@1.4.0` is development-only. The encoder draws a high-contrast QR with a four-module quiet zone directly to canvas. No remote image generation, data URL, capability DOM attribute, download, clipboard or Web Storage persistence. Root lockfile retained; no existing dependency version was upgraded. Production `npm audit --omit=dev` reports zero advisories.
- A reviewed issuance renders its QR with the explicit bearer-copying warning and expiry. Hide/Show is distinct from cancellation. Hidden/pagehide conceal the QR; leaving the screen forgets its local capability, including one arriving after route disposal, while retaining safe status/cancel targets for that sign-in. Expiry/account disposal/known terminal status clears local authority. Status/cancel are explicit; no background network polling or playback-status claim.
- Lost issuance responses retain only a safe attempted ID for owner reconciliation; no automatic replay or capability recovery. Cancellation reports actual claimed/cancelled/expired state, never remote/offline recall. Later Studio changes cannot alter the issued snapshot. Live receive/player/End session is still unimplemented and the panel states that limitation.
- Replaced the obsolete 13 sender/seven Studio-scanner unit scenarios with nine offer/QR scenarios; backend/shared receiver-first and device regressions remain required until QR4. Replaced six old dual-viewport sender scenarios with eight generator scenarios (16 checks). Total units are now 314, not 325; no test is skipped or coverage floor lowered to obtain that change.
- Real local Auth/Edge/Postgres browser tests independently decode the actual canvas in memory, claim exactly one immutable 1,201-cue snapshot with blank pauses, 93 BPM/fractional beats, inactive decimal duration and display settings, and deny replay/cancelled offers/foreign-account management. Also verify review Escape/Enter/focus, Hide/Show, route forgetting without cancellation, theme axe/layout at desktop/mobile, dirty/stale saves, lost successful issuance, expiry, account cleanup/late responses and real capacity cooldowns surviving navigation.
- Protected Auth reporting now prevents explicit and implicit diagnostic artifacts before persistence, with metadata-only XML and independent CI scan/upload gating. Twenty-two Auth wrapper/runtime/artifact tests and 26 Connect wrapper/refusal/runtime/artifact tests pass, including encoded/compressed/binary/report-tree rejection and safe assertion-location parsing. A separate synthetic Playwright success/failure check confirmed exit status/count preservation without private diagnostic files. No real QR image was captured or saved.
- Intermediate Auth runs found an expiry-clock function captured before a test clock replacement and a test using full navigation that correctly lost sign-in-scoped receipts. The controller now consults the current injected wall clock, and the immutability scenario uses client-side navigation. Safe-location reporter/test import issues were corrected; final real Auth gate passes 38 checks, zero failures/skips. Assertions, quotas, privilege boundaries and coverage floors were not relaxed.
- `npm run ci` was attempted twice. Strict package/app/test/Deno checks, lint, all 314 units and both production builds passed each time, then unchanged Live failed `apps/live/e2e/performance-hud.spec.ts:164` in the active-BPM/time-adjustment scenario: expected 121 BPM/5 seconds but observed unchanged 120 BPM/4 seconds. The full Live suite passed all 158 checks earlier; focused repetitions later failed, so this is not a green full-CI claim.
- Reproduced that failure independently against committed `06beb5e` in an isolated worktree with no tracked Live changes: the display-600 scenario ran twice with one failure/one pass (expected five seconds, got four). No Live code/test changes or retries/skips were introduced. Repair belongs to the next separate Live checkpoint; accumulated CI remains blocked until it is addressed.
- Explicitly ran every gate after the serial Live blocker: `npm run test:browser:studio` (40 pass), `npm run test:db` (nine runner tests, clean SQL lint, 389 SQL assertions, 22 lock-observed races), `npm run test:browser:studio:auth` (38 pass, no skips), and `npm run test:connect` (eight Deno tests with nine HTTP substeps plus 26 Node safeguards). Meta's unchanged structure validator and `git diff --check` pass. Shared-package coverage remains 97.98% statements, 96.23% branches, 96.84% functions, 99.66% lines.
- Existing Vite >500 kB chunk and Supabase explicit-local deprecation warnings remain. Hosted QR functions/migrations are not deployed; current hosted builds cannot use this local-only backend until separately approved deployment. No remote CI verification, simulator, physical camera/glasses, production security/load or forensic-erasure claim.
- Stop for Studio review with the full-CI blocker explicit; leave changes unstaged/uncommitted. No automatic commit/push/deploy. Next is the separate Live scanner/player/End session checkpoint and its existing timing-input stabilization, followed by QR4 retirement. Suggested commit after review: `feat(studio): generate single-use session QR codes`.
