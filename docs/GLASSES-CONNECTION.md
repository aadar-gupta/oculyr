# Remembered glasses connection
Plan `084a4756-9ca1-4273-8407-86d338790ce3` replaces Live's default single-text
receive screen with a read-only account library. Phase 1 adds backend/shared
contracts and Live; phase 2 adds Studio approval/management. Both are implemented
locally, not activated on the hosted backend by these checkpoints. Sports is separate.
Hosted activation requires separate approval. The old `/receive` frontend and
handoff/guest/offer/device backend contracts remain compatible, not the default.

## Authority and storage
An explicit Connect glasses action creates a ten-minute nine-character routing
code and independent 256-bit `oculyr_glasses_proof_v1_` proof. Only verified,
non-anonymous account approval followed by the proof holder's atomic exchange
creates a connection. The code alone cannot exchange or download. Creation and
exchange are never automatically replayed after uncertainty.

Exchange returns a random `oculyr_glasses_v1_` bearer once. The database stores
only `SHA-256("glasses:credential:v1:" + bearer)` in a separate private table.
Proof hashes use `glasses:proof:v1:` and codes use a distinct `glasses:code:`
HMAC purpose. No legacy credential grants this API; the glasses bearer cannot
grant legacy defaults writes, account JWT access or handoff/offer consumption.
All new SQL RPCs are service-only, with RLS-enabled private storage and empty
search paths. Account RPC ownership comes from server-verified Auth.

As explicitly chosen by the user, Live remembers only version, bearer, device ID
and owner ID under `oculyr.live.glasses.v1:<configured-project-origin>`. This is
ordinary browser bearer storage, not encrypted hardware storage: same-origin
JavaScript/XSS can read it. Protect the app origin/CSP and revoke lost/shared
connections. Storage can be denied, corrupted or evicted. A failed write is
reported as connected for this open app only. No private file/listing, timing
state, account JWT, pairing proof or login password is stored.

Restoration validates device/owner identity with the server before exposing a
library. Transient failure requires explicit retry, never implicit re-pairing.
Authorization rejection clears memory and attempts removal of the remembered
key; removal failure is visible and the current controller will not reread it.
Other browser-local writing is never read, migrated or cleared.

## Endpoint contract
All new requests are POST JSON, limited to 16 KiB, relative to
`<project>/functions/v1/`. Responses remain bounded at 4 MiB and no-store.
Query parameters and unknown request fields are rejected.

- `connect/glasses/pairings`: `{name,proofHash}` returns ID, code, expiry and
  two-second minimum poll interval.
- `connect/glasses/pairings/:id/poll|exchange|cancel`: `{proof}`. Poll returns
  pending/approved; exchange returns device metadata plus the once-only bearer;
  cancel invalidates pending authority and any pending approved connection.
- `connect-account/glasses/account`: verified JWT plus strict action-specific
  bodies for lookup, approve, request status, devices, rename and revoke.
  Request status reconciles a lost approval/exchange without returning secrets.
- `connect/glasses/device`: `{}` returns metadata after credential validation.
- `connect/glasses/folders`: `{cursor}` returns an owner-only page.
- `connect/glasses/texts`: `{cursor,folderId}` returns an owner-only page;
  null folder means unfoldered texts. Foreign/missing folders are unavailable.
- `connect/glasses/texts/:id`: `{}` downloads one coherent complete saved text
  and all cues under the existing parent lock.
- `connect/glasses/disconnect`: `{}` revokes the current credential.

Device metadata, folder/text listings, complete downloads and disconnect use
the glasses bearer header.
No text/folder mutation or saved-default write exists. Every operation rechecks
credential/revocation/account eligibility. Folder and text pages contain at most
100 records with validated increasing-ID cursors; the UI can request all pages.

## Versioned hierarchy reads
Checkpoint 1 of plan `5d8ab974-0e95-4f5d-a7e3-8261c6e24e45` adds
`connect/glasses/library` without changing the old flat `folders` endpoint.
It requires the Studio-owned nested-folder migration `20261222000200` followed
by `20261222000300_glasses_hierarchy_read.sql` and the updated Connect handler.
Hosted activation is separately gated; this checkpoint does not change Live UI.

The strict request body is
`{version:1,folderId:UUID|null,foldersCursor:UUID|null,textsCursor:UUID|null}`.
At root, `folderId:null` selects only root folders and unfiled texts. A folder
selects only its immediate child folders and directly assigned texts.
Each collection has its own increasing UUID cursor and at most 100 records.

The response contains exactly `version`, `ownerId`, `folderId`, `folder`,
`parent`, `folders` and `texts`. Each collection is `{items,nextCursor}`.
`folder` and `parent` are null at root; a root-level folder has null `parent`.
Folder wire records include `id,owner_id,parent_id,name,created_at,updated_at`;
text wire records retain the existing summary fields, never cue writing.
The SDK exposes camel-case `GlassesFolder` metadata with required `parentId`
through `GlassesConnection.library(query,signal)`, after `me()` verification.
It snapshots the query, binds owner/location/relationships, rejects malformed
pages and returns immutable metadata without adding persistence.

Missing, deleted or foreign locations return unavailable, not an empty success.
Cursors must still identify a row in the same owner/location collection;
a deleted or moved cursor returns invalid request and requires an explicit
refresh from null cursors. No fallback to account-wide listing is performed.
These failures do not themselves revoke a valid connection.

`glasses_browse` is service-only and shares existing credential, verified-owner
and committed quota checks. It locks the connection, then the same account
hierarchy advisory key used by Studio moves, rechecks account eligibility and
reads current/parent context, ancestry validity, cursors and both pages from one
MVCC snapshot. Recursive ancestry uses distinct-row UNION termination so a
malformed cycle cannot cause an endless traversal. It grants no folder/text
write or move authority and does not change the saved snapshot download API.

## Quotas and races
Separate committed minute budgets: start 5/shared-source and 60/global; account
60/owner, 100/shared-source and 300/global; poll 60/request, 300/shared-source and
3,000/global; exchange 30/shared-source and 100/global; reads 120/device,
300/shared-source and 3,000/global. Forwarded-IP headers are not identity.
At most 20 non-revoked connections may belong to an account; approval admission
is serialized. Old pairing rows are pruned in bounded request-time work after
expiry plus 24 hours. Remembered connections deliberately last until revoked or
their account is deleted; they are not governed by guest handoff retention.

Pairing operations lock the request before its connection. Library operations
and revocation share the connection lock. Competing approvals/exchanges have
one winner; expiry is checked after lock waits. Revoke winning against a queued
read denies the read; a completed download remains independent.

## Live lifecycle and UI
Root/folder routes use Toolkit Page and one VerticalList. Static connection,
empty and error branches use one ScrollView and sibling bottom action dock.
Directional focus, semantic row names and Back are browser-tested. Only the
active visible pairing screen polls; Help/Settings/hidden pages suspend it.

Live downloads a complete saved snapshot before sync/playback; unsaved Studio
drafts never appear. Cue limits are checked without truncation or write-back.
Playback can continue independently offline. Home/End stops the engine and
clears downloaded text/session adjustments while keeping the account connection.
Back cannot resurrect discarded text. Disconnect clears local state first and
attempts server revocation; if offline or uncertain, Studio must revoke the
remaining connection. No claim of remote erasure of offline copies is made.

Public fixtures are synthetic and non-authorizing. Actual local Auth/Edge/SQL
and remembered browser-credential tests use the existing protected report guard:
no screenshots, trace, video, DOM dumps, private console output or implicit
failure context. Redaction recognizes full, partial and bare glasses prefixes.
Desktop tests do not certify glasses storage continuity, suspension behavior or
physical hardware operation.

## Studio approval and management
Studio exposes Connect glasses from its verified workspace header and settings,
without navigating away from an open draft. Entering a grouped nine-character
code performs lookup only. A separate review discloses read-only access to
**all saved files and folders**, saved-only content, device-name impersonation
limits, remembered-browser authority and inability to recall offline copies.
Only Approve account access dispatches approval.

The controller is bound to a captured verified owner/auth generation. Code and
device metadata stay in memory; Studio never receives the glasses credential.
Code edits, dismissal, expiry or hiding invalidate an unsubmitted review.
Already-dispatched approval is not silently cancelled on closure. Unknown
outcomes retain a request locator for explicit status; an early 404 does not
exclude a delayed commit and cannot release the request for replay. A known
connection can be explicitly revoked, including while pending, with confirmation.

Settings provides explicit paginated refresh/load-more, rename and confirmed
revoke. Connected means authorized at the last successful check, not online.
Connection management never saves text or overwrites preferences. The normal
editor no longer starts one-text sends; unresolved legacy delivery management
remains available through its existing account-lifetime receipt controller.

The protected Studio harness also builds unchanged Live and serves its fixed
loopback preview, acquiring the Live-preview lock before the database lock.
Desktop/mobile Studio approval and revoke are exercised against Live at the
600 × 600 glasses test profile, with the same capture/file/report guards.
No private screenshots, traces, HTML diagnostics or new report channels are
permitted. Concurrent Sports source is outside this checkpoint's isolated
validation baseline; consult the implementation evidence before claiming a
combined working-tree CI result.

## Studio QR pairing (shared codec only)

[Meta's web app overview](https://developers.meta.com/wearables/web-apps/) now lists camera capture. [Meta's installation guidance](https://www.meta.com/help/ai-glasses/1472020155098207/) excludes camera access for web apps added by URL. The earlier blanket assumption that all glasses web apps lack camera access is outdated. Oculyr's camera permissions and supported capture method still need device verification.

The Studio QR format is `oculyr-glasses:1:<canonical UUIDv4>`. It identifies a pending request. Scanning it grants no access. Never include a credential, proof, private text or URL. Live decodes a bounded frame locally. Server registration, expiration, binding to one Live request, explicit verified Studio approval and proof exchange must be wired before use.

Both screens should offer **Not working? Try a manual connection code**. In Studio this opens the existing input. In Live it shows the grouped nine-character code. Before a scan the devices have no common request, so each can switch independently.
