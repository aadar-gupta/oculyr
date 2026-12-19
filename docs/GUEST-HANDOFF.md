# Guest handoff foundation and retention

Checkpoint A of plan `e6256d26-f155-46bd-93f5-f946e0e19c79` covers backend/shared
contracts only. Studio's no-sign-in editor and notices are a separate checkpoint;
Live frontend source is unchanged. No hosted activation is implied.

## Data and authority boundaries

Guest drafts belong in memory only when the frontend is implemented. The backend
does not create anonymous Auth users, profiles, scripts, folders or preferences.
Sending stores one complete immutable snapshot in the private handoff table.

`GuestText` contains exactly title, description, Song/Speech type, an allowed
default mode, independent presets and 1–5,000 ordered cues. Ownership, saved
versions, folders, display settings and unknown fields are rejected. Cue text is
bounded by the shared 80-Unicode-code-point policy; whitespace is preserved.
Titles/descriptions and all active/inactive numeric settings are bounded too.
The SQL boundary independently validates types, nested fields and ordering.

A ready handoff is explicitly classified as account or guest:

- Account: verified Auth owner, no guest-management digest. Existing account RPC
  save/version behavior and gateway JWT verification remain intact.
- Guest: no Auth owner and a guest-management digest. The receiver-compatible
  snapshot uses the handoff UUID as synthetic owner/script metadata, never as
  an account identity or authorization grant.

The independent receiver proof is still the only download authority. Guest
sender proofs, short codes, stored digests and legacy QR/device credentials do
not authorize consumption or account/library access.

## Guest endpoints

All operations are POSTs under the proof-oriented `connect` function, use
restrictive configured CORS and `Cache-Control: no-store`, and accept no
account/device Authorization header.

- `/guest-handoffs/policy`: empty body; returns availability and the fixed
  retention/receive-window constants, never scheduler internals.
- `/guest-handoffs/lookup`: code (current Live sessions issue nine characters);
  returns only ID and expiry. The Edge parser retains legacy handoff-code
  compatibility; the new guest client accepts only the strict nine-character form.
- `/guest-handoffs/attach`: ID, code, sender digest and narrow guest text.
- `/guest-handoffs/:id/status` and `/cancel`: private sender capability preimage;
  return only ID, expiry and actual state.

The attachment request alone has the 4 MiB document/body ceiling. Existing
account/device/receiver requests retain their 16 KiB ceiling. Final expanded
snapshots are checked against the 4 MiB storage ceiling.

The client generates a canonical random 256-bit `oculyr_guest_v1_` capability
and submits only `SHA-256("guest-sender:v1:" + capability)` on attachment.
Management sends the capability in a private POST body; it is never returned in
ordinary receipt/error serialization, a URL, a cache or browser storage.
Redaction recognizes complete, partial and bare guest prefixes.

Failed requests consume separately committed guest source/global/request
budgets. Source identity remains a conservative shared bucket until trusted
ingress provenance exists; forwarded-IP headers are not authority.

## Races and uncertain responses

Account attachment, guest attachment, consumption and cancellation lock the same
handoff row. Management locks by ID first, then authenticates the winning sender
after waiting. Guest sender classification and digest cannot rotate after
attachment. Consumption/cancellation clear content, code and receiver proof
authority; terminal guest management metadata is retained only until cleanup.

`GuestHandoffClient` reserves attempted IDs before the first await and never
automatically repeats attachment. An uncertain attach exposes a memory-owned
`GuestDelivery` through `GuestAttachError`, not its secret or writing.

An early unavailable status for an **unknown** attachment cannot prove that a
delayed request will never commit, so its management proof remains available for
explicit reconciliation. Unavailable after an established ready receipt clears
management authority without pretending the text was received or cancelled.
Cancellation reports consumed/expired when that is the actual winner.

Code expiry alone does not prove consumed versus expired. Management can
reconcile after code expiry, remains memory-only, and is cleared on known
terminal state, authoritative unavailable, disposal or its bounded local
retention deadline. Closing a local client is not server cancellation or recall.

## Scheduled cleanup and seven-day policy

Access still expires after **ten minutes**, not seven days.

The migration proposes one fixed SQL-only pg_cron job:
`oculyr-handoff-cleanup-v1`, every ten seconds, executing only
`select private.cleanup_handoffs();`.

Each run uses bounded `FOR UPDATE SKIP LOCKED` work:

- Clear up to 500 expired waiting/ready handoffs and their payload/download
  authority.
- Remove up to 500 old rows. Guest rows target removal after 24 hours from
  creation, well before the seven-day active-database outer policy; existing
  non-guest expired rows use the prior 24-hour-after-expiry metadata rule.
- Prune up to 1,000 of this job's completed run-history rows older than 24 hours.
  Never remove other jobs' history or saved account data.

Lookup and attachment fail closed unless the exact named job is active with the
expected command, schedule, database and owner, and its latest completed run
really succeeded within 30 seconds. Later failures, invalid/future evidence,
stuck runs, guest metadata older than six days or retained snapshots expired for
over a minute make it unhealthy. Attachment rechecks health and expiry inside
the locked SQL transaction. Status/cancel remain available during a cleanup
outage.

pg_cron 1.6.4 normally creates `starting`/`connecting`/`sending` history rows before assigning
`start_time`. Only correctly configured startup rows newer than the latest
genuine success may have this temporary NULL value, and that actual success must
still be fresh within the unchanged 30-second window. A NULL start on completed,
running or older orphan rows is unhealthy; an indefinitely starting job becomes
unhealthy as its last success ages. Capture the comparison clock after reading
completed evidence so a concurrent real completion is not mistaken for a
future timestamp.

The 30-second health window intentionally favors privacy policy over guest-send
availability during maintenance. A bounded successful run is not sufficient if
old/locked backlog remains. Alert on failures, oldest retained row and backlog
well before the outer deadline; restore cleanup before accepting new guest text.

This is an active-service database policy, not a promise that a database outage,
provider backups or independently downloaded offline copies can be erased on a
wall-clock deadline. Consume/cancel normally clear the payload much earlier.
Do not advertise hosted seven-day deletion until the operational gate is
approved and verified.

## Local tests and hosted activation

Use only the existing fail-closed local wrappers. Database tests wait for a real
scheduled success rather than inserting a fake health heartbeat. Concurrency
tests cover both guest/account winner orders and management/consume/expiry/job
races, plus a locked old row that is removed by the actual scheduler after
unlock without request-time cleanup traffic.

Real HTTP tests privately receive generated **local-only** signing material to
create fixtures without spending the receiver's separately tested start quota.
They use the real Edge/Postgres guest paths and unchanged receiver parser, not
mock transport as a substitute. Protected diagnostics stay generic; capabilities
and private request/response bodies must not enter artifacts.

The local Connect wrapper additionally installs a zero-argument service-only
aggregate counter for Auth/profile/preferences/script/cue/folder totals, atomically
revoking ordinary callers before commit. This verifies no account persistence
through the real guest HTTP flow without broadening production table grants.
It is not a migration or production RPC, is dropped during ordinary/failure
cleanup, and is also removed by the next isolated database reset after an abrupt
termination. No private record content is returned or captured.

Hosted migrations, functions, job activation and Studio rollout require their
own explicit approval. Verify job health, backlog, restrictive origins and a
synthetic hosted transfer first. No frontend, hardware, simulator, production
retention or private-backup erasure claim follows from checkpoint A tests.
