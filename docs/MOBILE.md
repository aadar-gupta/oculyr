# Future Oculyr iOS and Android applications

## Status and scope

This is a preparation guide, not an implemented mobile application or a commitment to a framework. The core Oculyr MVP remains web-first and requires no custom Android/iOS companion.

Potential future mobile products:

- **Oculyr Studio on mobile**: library, cue editing, timing rehearsal, setlists, account settings, and Connect approval.
- **Oculyr controller**: optional remote commands for a paired Live session, only after a real transport/protocol is built.
- **Phone teleprompter**: a separate phone playback surface using Oculyr Sync, not an emulation of Neural Band input.

An Oculyr phone app would not replace Meta's setup app or automatically gain access to its gestures, display, installation, or device controls. Native wearable integrations require a separate review of current official Meta SDK capabilities, eligibility, and supported hardware. Nothing in this guide establishes those capabilities.

## Recommended direction to evaluate later

Start by making Studio responsive and assessing its mobile web experience. If app-store distribution, secure platform credential storage, or deeper native integrations become requirements, evaluate **React Native with Expo** as a proposed default for shared TypeScript logic.

Alternatives:

- **Capacitor wrapper**: greater reuse of existing React DOM/Tailwind UI, with native plugins for required functionality. Requires careful WebView security, authentication callbacks and store-policy review.
- **SwiftUI and Kotlin/Compose**: highest platform-specific control, at the cost of duplicated presentation code and a deliberate strategy for TypeScript engine reuse or equivalent native implementations.
- **Mobile web/PWA**: least new platform code; installation, background, offline, storage and notification capabilities must be tested separately on actual iOS and Android versions.

Do not scaffold all options. Choose one after a small physical-device prototype validates authentication, secure storage, playback clock semantics, accessibility, and offline behaviour.

## Proposed repository structure and sharing

If React Native is selected, consider one `apps/mobile` workspace for shared iOS/Android screens with platform adapters. Use separate native workspaces only when requirements justify the maintenance cost. Nothing should be added until approved.

Reusable boundaries:

- `packages/shared-types`: entity validation, API contracts, timing limits and brand data; no DOM types.
- `packages/sync`: pure TypeScript engine with injected monotonic clock and scheduler adapters. Confirm native runtime clock/suspension behaviour before claiming timing parity.
- `packages/api-client`: shared protocol and error handling with injected fetch, auth and storage adapters.
- Supabase schema, RLS and authorized device endpoints: shared backend, not copied into a native-specific fork.

Not directly reusable in React Native:

- React DOM components, Tailwind web styles, HTML editor drag-and-drop, browser routers, service workers and Web Storage.
- Meta's web UI Toolkit: keep it in Live. Do not import it into native phone screens.
- Browser-focused authentication or cache implementations without a platform adapter.

Keep shared packages free of `window`, `document`, CSS imports and React DOM. Share semantic brand constants, but implement native accessibility and presentation with platform-appropriate controls.

## Authentication, links and session storage

Before implementation:

1. Re-read current Supabase mobile authentication guidance for the chosen runtime.
2. Register application/bundle identifiers and approved callback URLs for development, test and production.
3. Implement verification/recovery redirects and PKCE-capable flows using supported SDK/browser mechanisms. Do not put secrets or credentials in redirect URLs or logs.
4. Choose OS-backed credential storage through a maintained adapter (iOS Keychain and Android Keystore-backed storage). Verify actual plugin guarantees, backup behaviour, migration and failure recovery.
5. Handle foreground token refresh, expiration/revocation, logout, app restart and shared-device privacy.
6. Prefer verified Universal Links on iOS and App Links on Android for production callbacks; document custom-scheme fallback and hijacking risks.

Association files, entitlements/intent filters, HTTPS hosting, callback allowlists and cold/warm link routing all require configuration and physical-device tests. Placeholder Oculyr domains cannot provide verified links until ownership is confirmed.

Public Supabase URL/publishable keys are configuration, not authorization. RLS and verified sessions remain required. No native bundle may contain a service-role key or database password.

## Connect and wearable interoperability

The phone app may approve a glasses pairing code using the authenticated Studio-side protocol. Approval must retain server-side ownership, expiry, rate limits and single-use rules.

Do not give the phone a glasses device credential just because both belong to the same user. Treat user sessions and wearable device credentials as separate principals.

Future remote control needs a new authorized session protocol:

- Bind a controller to one explicit performance/device with wearer consent.
- Authenticate and scope every command; include sequence IDs, duplicate rejection, expiration and reconnect semantics.
- Define latency/reordering behaviour and prevent reconnect from replaying old next-cue commands.
- Manual controls on Live must still work offline; a controller connection is optional.
- External beat/MIDI/audio synchronization requires an implemented clock/input transport and measured latency. It is not provided by merely sharing BPM.

Do not assume Bluetooth access, background delivery, Neural Band events, direct display streaming, or replacement of Meta's installation flow. Investigate current official APIs before promising any of these.

## Offline editing, playback and lifecycle

Choose a transactional local database/cache appropriate to the framework; namespace data per user. Define synchronization versions, conflicts, ordering operations, migration, encryption requirements and logout deletion.

Phone playback must preload the full script and use the same timing contracts. Test clock behaviour across foreground/background, device sleep, interruptions, process termination and restoration.

Proposed safe default: pause when the app is no longer active and require explicit resume. Do not request background audio or other execution modes solely to keep a silent teleprompter alive. Background execution, screen-awake requests and notifications need a justified feature, platform approval, consent and battery testing.

Revocation cannot erase an offline script already downloaded to a phone or glasses. Communicate that limitation and choose retention/re-authentication policies deliberately.

## Platform-specific work

### iOS

- Obtain access to macOS/Xcode and compatible physical test devices; verify current framework/toolchain requirements.
- Select bundle ID, signing team, provisioning and distribution strategy. Apple developer enrollment and store submission may involve fees and require explicit approval.
- Configure app capabilities and associated domains only for implemented features.
- Integrate secure storage, system browser authentication and lifecycle callbacks.
- Test Dynamic Type, VoiceOver, contrast, reduced motion, safe areas, keyboard input and tablet layouts if supported.
- Review current App Store privacy disclosures, data deletion, privacy manifest/SDK obligations and sign-in rules for the exact auth features offered.
- Validate TestFlight and release builds, not only simulator development builds.

### Android

- Select application ID, minimum/target SDK, JDK/Gradle/Android Studio versions and compatible framework versions.
- Plan debug/release signing and secure key custody; keep keystores and signing secrets out of Git.
- Configure verified App Links and exact intent filters; test cold-start callback delivery.
- Integrate secure storage and process/lifecycle restoration; test battery restrictions and process death on more than one manufacturer.
- Test TalkBack, font scaling, contrast, gesture/navigation modes and soft-keyboard behaviour.
- Review current Play Console enrollment, testing prerequisites, Data safety, deletion, target-API and release requirements before committing to distribution.
- Validate signed release builds on physical devices; emulator success is insufficient.

## Permissions and privacy

Start with no optional sensitive permissions. Basic HTTPS library access and pairing-code entry do not justify microphone, camera, location, contacts, sensors or Bluetooth permissions.

Only add permissions for explicit features: for example, QR scanning may use the camera, and actual audio analysis may use microphone input. Provide denial/revocation fallbacks and explain purpose in platform prompts.

Document collected personal data, scripts, device metadata, retention/deletion, crash reporting and analytics. Keep script bodies, credentials and auth URLs out of logs. Review third-party SDK privacy before adding them.

## Proposed future checkpoints

Each requires approval and a separate commit/review; none is part of the current web implementation.

1. Product/framework decision record and compatibility prototype.
2. Shared-package native compatibility and deterministic clock tests.
3. Mobile shell and accessible local library/rehearsal UI.
4. iOS authentication/link/storage integration and physical-device validation.
5. Android authentication/link/storage integration and physical-device validation.
6. Shared cloud library/editing/offline conflict resolution.
7. Mobile Connect approval and device revocation.
8. Optional controller protocol/security work, only if separately scoped.
9. Platform-specific release signing, CI, privacy documentation and store readiness.

## Acceptance and test strategy

- Reuse Vitest for pure packages; add native component tests for the chosen framework.
- Keep Playwright for web flows. Select a native E2E runner such as Maestro or Detox only after framework compatibility evaluation.
- Test registration/verification/recovery/logout, token loss/refresh, offline edits/conflicts, data isolation, pairing races and revoked credentials.
- Test malicious/unexpected deep links and ensure callbacks cannot log or leak secrets.
- Exercise playback boundaries, manual activation, interruptions, sleep/resume, clock discontinuities and long performances.
- Verify native accessibility on real devices with VoiceOver and TalkBack.
- Run clean release builds on iOS and Android; exercise app upgrades, local database migrations and reinstall/restore.
- Record OS/device/framework versions and actual test evidence. Neither desktop browser tests nor the Meta simulator prove native phone behaviour.

## Decisions to revisit

Target audiences and minimum OS versions; native versus wrapper approach; store versus internal distribution; offline retention; secure credential persistence; editor complexity on phones; controller scope; notification needs; privacy policy/support ownership; signing-account ownership; and available physical devices.

Store policies, SDK compatibility and platform capabilities are not verified by this planning document. Re-read official Apple, Android, framework, Supabase and Meta documentation when the mobile work is approved.
