import type { Page } from './content.ts'
import { section } from './components/fragments.ts'
import { apps, contactEmail } from './config.ts'

const draft = {
  category: 'Legal review draft',
  draft: true,
  toc: true,
}

export const legalPages: Record<string, Page> = {
  privacy: {
    ...draft,
    title: 'Privacy Policy',
    description: 'Draft information about data used by the Oculyr website, Studio and Live.',
    body: `
    ${section('Scope', '<p>This draft describes the public website, Studio and Live. It covers website visits, Studio accounts and content, remembered read-only glasses connections and retained compatibility transfers. The policy has no effective date until approved.</p>')}
    ${section('Website visits and video', '<p>This website serves static pages without a contact form, an account form or first-party analytics or advertising scripts. It may save your theme preference in browser storage. A hosting provider processes requests needed to deliver pages. The homepage video is hosted on this site. Opening Getting started loads YouTube’s privacy-enhanced player, which contacts YouTube even before playback. YouTube processes requests under its own privacy practices. Privacy-enhanced embedding is not a promise of anonymous or tracking-free viewing. Following the YouTube or MetaGlassApps links also contacts those external services.</p>')}
    ${section('Studio accounts and content', '<p>Studio uses Supabase for account authentication and storage. Signing up uses an email address and password. Studio stores one optional email preference for notifications, promotions and product updates. It starts off. You can change it in Settings. Account verification and password resets are separate. Studio sends saved titles, text, folder organization, timing and account preferences to the configured Supabase service so they can be retrieved by the signed-in owner. Studio’s browser storage can hold the Auth session and verification state. Database access policies are designed to scope user data to its owner.</p>')}
    ${section('Live connections and loaded texts', '<p>A verified Studio account explicitly approves read-only access to all saved files and folders. Unsaved drafts are excluded. Live uses a dedicated revocable credential, not the Studio account login, for saved-library reads. The remembered connection may store that credential and minimal device/account binding in origin-scoped browser storage. This is accessible to same-origin JavaScript and is not hardware-protected. Live validates access online before showing a restored library.</p><p>Private listings, downloaded writing and playback state remain in memory. Live downloads a complete saved snapshot before playback. Its offline cache contains only public app assets, not private content. Home or End session clears the performance, not the account connection. Disconnect or Studio revocation stops future authorized reads, but cannot erase an offline copy already downloaded. Older one-text transfers retain separate expiry, proof and status contracts.</p>')}
    ${section('Providers, logging and permissions', '<p>Oculyr uses Cloudflare Pages to serve the production apps and Supabase services for authentication, storage and transfer. Meta software operates the glasses runtime and its own installation and device services. Live uses standard keyboard and pointer events delivered by that runtime. The current Live headers deny camera and microphone access. Hosting and authentication providers can process request and operational data as part of their service.</p>')}
    ${section('Retention, access and correction', `<p>A pairing code expires within ten minutes; an approved remembered connection lasts until revoked or otherwise rejected, rather than expiring with that code. Reloading loses loaded writing and playback, not necessarily the connection. These are separate from provider logs, cleanup and backup schedules. Manage saved texts in Studio. See <a href="/data-deletion">Data Deletion</a> for removal actions, or email <a href="mailto:${contactEmail}">${contactEmail}</a> with privacy questions. Do not include credentials or private writing.</p>`)}`,
  },
  terms: {
    ...draft,
    title: 'Terms of Service',
    description: 'Draft terms for using Oculyr Studio, Live and the public website.',
    body: `
    ${section('Using Oculyr', '<p>Oculyr includes a writing workspace and a wearable cue playback app. These draft terms have no effective date until approved. Third-party hardware, Meta software and linked services may have separate terms and accessibility or availability requirements.</p>')}
    ${section('Accounts and content', '<p>Keep your sign-in credentials private. Use Oculyr with content you have permission to use, including lyrics and scripts. You retain your rights to content you create. Saving or sending a text authorizes the service to process and display it for those actions. Avoid entering information you cannot share with the intended recipient.</p>')}
    ${section('Read-only account access', '<p>Verify the connection request before approving it. Approval grants access to all saved texts and folders in your account, not only the text currently open. Treat active codes, credentials and old sharing QR codes as sensitive. A device can retain a downloaded snapshot offline; revocation stops future reads, not an already downloaded copy. Changes in Studio are read when a fresh saved snapshot is loaded, not silently applied to an ongoing performance.</p>')}
    ${section('Wearable safety and timing', '<p>Use the display only when it is safe to divide your attention. Stop using it if it obscures important information or distracts you. Follow Meta’s hardware safety guidance. Playback depends on configured cue timing, focus, and device behavior. Check your setup before a performance and keep independent access to any critical instructions.</p>')}
    ${section('Availability and rights', '<p>Installation, synchronization and access may be affected by network availability and third-party services. Applicable consumer and privacy rights continue to apply. Review the <a href="/privacy">Privacy Policy draft</a> for data practices.</p>')}`,
  },
  'data-deletion': {
    ...draft,
    title: 'Data Deletion',
    description: 'Draft instructions for removing saved texts, ending Live sessions and permanently deleting your account.',
    body: `
    ${section('Delete a saved text', '<p>Sign in to Studio, locate the text in the library, use its delete action and confirm the title. Check that the item disappears. Previously sent snapshots are separate copies.</p>')}
    ${section('Clear a Live performance or connection', '<p>Select Home or End session to clear the loaded text without disconnecting the account. To stop future library reads, use Disconnect glasses in Live or confirm revocation in Studio Settings. An offline revocation may remain unconfirmed; a downloaded offline copy cannot be remotely erased. Retained legacy status/cancel controls manage unresolved older transfers separately.</p>')}
    ${section('Clear local data', '<p>Sign out of Studio to clear the active Auth session. Disconnect Live before clearing its origin’s site data when possible, so revocation can be requested. Browser site settings can remove remembered credentials, cached public app files and preferences on that device; removing local data alone is not proof of server-side revocation. Saved cloud texts remain until removed in Studio.</p>')}
    ${section('Delete your account', `<p><strong>You will permanently lose everything in this account. This cannot be undone.</strong> Export any writing you want to keep first.</p>
    <ol><li>Sign in and open <a href="${apps.studio}/settings">Studio Settings</a>.</li><li>Under Your account, select <strong>Delete account</strong>.</li><li>Enter your current password and choose <strong>Permanently delete account</strong>.</li></ol>
    <p>This removes your sign-in, saved texts, folders, preferences and glasses connections. Unsaved drafts will be lost. Deletion cannot recall exported files or offline copies. Provider backups and logs follow separate retention schedules.</p><p>We do not process account deletions by email.</p>`)}`,
  },
}
