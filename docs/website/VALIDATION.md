# Website validation

The source review used Desktop Oculyr revision `09b5f75`. The work is staged under the writable Developer workspace. Studio and Live source files were used read-only.

| Check | Result |
| --- | --- |
| Website Node tests | Seven pass. Tests cover timing and playback state, all 18 route titles, canonicals, internal links and fragments, image file presence and public legal draft rendering. |
| Strict TypeScript | The shared rendering, content and browser test sources were checked independently with the existing TypeScript toolchain. |
| Website ESLint | Checked inside the combined verification tree with the existing ESLint dependencies. |
| Studio and Live regression builds | Passed in an isolated copy using the checkout's installed dependencies. Vite reports existing chunk-size warnings. |
| Existing deployment guards | 14 pass with the GitHub release-scope change. |
| Astro production build/check | Blocked. npm registry resolution fails in this session, and Astro is absent from the local cache. The shared lockfile requires regeneration in the integrated checkout. |
| Live server | Loopback listen returned EPERM. A file-based preview was prepared for review. |
| Browser, mobile, axe and screenshots | The Playwright suite is configured. Local Chromium and Firefox could not launch under this session's restrictions, and the browser access host was unavailable. |
| Hosted app checks | The public web tool did not load the Studio and Live URLs. Current production screen parity, installation scanning, physical input and signed-in handoff remain unverified. |

After integrating the patch, run the commands in [README](README.md) and follow the [release checklist](RELEASE_CHECKLIST.md).
