# Legal review required before publication

The anonymous website legal routes display review drafts and are excluded from the sitemap. Set an effective date only after approval. Confirm these decisions with the Oculyr operator and qualified Canadian counsel.

| Item | Evidence and outstanding decision |
| --- | --- |
| Operator and contact | Confirm legal operator name, jurisdiction, publication address if required, privacy lead, accessible contact channels and response process. |
| Applicable law | Review PIPEDA applicability, provincial obligations including Ontario consumer requirements, cross-border processing and mandatory disclosures. Confirm markets, eligibility and any age requirements. |
| Service providers | Inventory Cloudflare, Supabase, Meta, outbound email and any other provider. Validate production regions, subprocessors, contracts and tracker settings. |
| Auth and storage | Studio source uses Supabase Auth (email/password, verification and recovery), namespaced browser Auth state and cloud saves. Owner policies scope application data. Confirm production configuration, Auth mail and browser data handling. |
| Live and legacy sharing | Live requests a temporary proof-backed one-text handoff, caches public shell assets and holds loaded text in memory. Current migration bounds session authorization to ten minutes. Legacy device and QR contracts remain present. Confirm which endpoints remain deployed, active credential lifetimes and rollout/retirement. |
| Logs and backups | Review Cloudflare, Supabase and email provider logging, source identifiers, retention, backup deletion and any analytics enabled outside the repository. Opportunistic database cleanup is distinct from a purge guarantee. |
| Permissions | Live's current headers deny camera and microphone. Confirm Meta permissions, platform responsibilities, website headers and physical runtime behavior in production. |
| Access and deletion | Establish a real request channel, identity verification, owner authorization, responsible contact and response process. Test deletion across Auth, content, sessions, legacy records, logs and restoration from backups. Confirm retention exceptions and escalation. Studio has no full self-service account deletion flow in the reviewed source. |
| Terms | Confirm the content-processing licence, prohibited use, service scope, pricing/billing (if any), remedies, consumer protections, changes to terms, dispute handling and wearable safety text. |
| Meta publication | Use finalized legal text at the three canonical HTTPS URLs and verify anonymous access before submitting. |

References are the [Office of the Privacy Commissioner of Canada business guide](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda-compliance-help/guide_org/) and the [Ontario business guide to consumer agreements](https://www.ontario.ca/document/business-guide-consumer-protection/types-agreements).
