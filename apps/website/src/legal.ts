import type { Page } from './content.ts'
import { section } from './components/fragments.ts'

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
    ${section('Scope', '<p>This draft describes the public website, Studio and Live. It covers website visits, Studio accounts and content, and temporary transfers. The policy has no effective date until approved.</p>')}
    ${section('Website visits', '<p>This website serves static pages. It includes no account form, contact form, analytics script or advertising tracker. It may save your theme preference in browser storage. A hosting provider processes the requests needed to deliver a page. The website links to external services, which operate under their own privacy notices.</p>')}
    ${section('Studio accounts and content', '<p>Studio uses Supabase for account authentication and storage. Signing up uses an email address and password. Auth supports verification and password recovery. Studio sends saved titles, text, folder organization, timing and account preferences to the configured Supabase service so they can be retrieved by the signed-in owner. Studio’s browser storage can hold the Auth session and verification state. Database access policies are designed to scope user data to its owner.</p>')}
    ${section('Live sessions and sharing', '<p>Live receives a single saved snapshot through a temporary session. An authenticated Studio sender can attach the selected text. Live uses a separate proof to receive it. Service records support routing, expiry, status, cancellation and rate limits. Treat active codes and older sharing QR codes as private. The received snapshot stays in page memory through the session and can be seen by the person using that display. Live’s offline cache is for public app assets. Ending the session clears the loaded copy from the running app. A previous recipient can retain what they have already seen.</p>')}
    ${section('Providers, logging and permissions', '<p>Oculyr uses Cloudflare Pages to serve the production apps and Supabase services for authentication, storage and transfer. Meta software operates the glasses runtime and its own installation and device services. Live uses standard keyboard and pointer events delivered by that runtime. The current Live headers deny camera and microphone access. Hosting and authentication providers can process request and operational data as part of their service.</p>')}
    ${section('Retention, access and correction', '<p>A session code expires within ten minutes in the source implementation. Expiration ends access through the session. It is separate from provider log, cleanup and backup schedules. Manage saved texts in Studio. See <a href="/data-deletion">Data Deletion</a> for available removal actions and account-request status.</p>')}`,
  },
  terms: {
    ...draft,
    title: 'Terms of Service',
    description: 'Draft terms for using Oculyr Studio, Live and the public website.',
    body: `
    ${section('Using Oculyr', '<p>Oculyr includes a writing workspace and a wearable cue playback app. These draft terms have no effective date until approved. Third-party hardware, Meta software and linked services may have separate terms and accessibility or availability requirements.</p>')}
    ${section('Accounts and content', '<p>Keep your sign-in credentials private. Use Oculyr with content you have permission to use, including lyrics and scripts. You retain your rights to content you create. Saving or sending a text authorizes the service to process and display it for those actions. Avoid entering information you cannot share with the intended recipient.</p>')}
    ${section('Sharing', '<p>Verify the receiving session before you send. Treat active codes and old sharing QR codes as sensitive. A recipient can view and retain a delivered snapshot. Changes to the Studio version apply when that version is sent in another session.</p>')}
    ${section('Wearable safety and timing', '<p>Use the display only when it is safe to divide your attention. Stop using it if it obscures important information or distracts you. Follow Meta’s hardware safety guidance. Playback depends on configured cue timing, focus, and device behavior. Check your setup before a performance and keep independent access to any critical instructions.</p>')}
    ${section('Availability and rights', '<p>Installation, synchronization and access may be affected by network availability and third-party services. Applicable consumer and privacy rights continue to apply. Review the <a href="/privacy">Privacy Policy draft</a> for data practices.</p>')}`,
  },
  'data-deletion': {
    ...draft,
    title: 'Data Deletion',
    description: 'Draft instructions for removing saved texts, ending Live sessions and requesting account deletion.',
    body: `
    ${section('Delete a saved text', '<p>Sign in to Studio, locate the text in the library, use its delete action and confirm the title. Check that the item disappears. Previously sent snapshots are separate copies.</p>')}
    ${section('Clear a Live session', '<p>Select Home or End session to clear the loaded text. In Studio, use the pending send controls to cancel an attachment that is still pending. A delivered copy cannot be recalled through cancellation.</p>')}
    ${section('Clear local data', '<p>Sign out of Studio to clear the active session. To remove other site data on a device, use the browser’s site settings for that specific origin. This can remove cached app files and preferences. Saved cloud texts remain until removed through Studio or an account request.</p>')}
    ${section('Request account deletion', '<p>Account deletion requires an operator-assisted request. A verified request channel has yet to be published. See <a href="/contact">Contact</a> for channel status. Keep passwords, authentication codes, session proofs and private wording out of requests.</p>')}`,
  },
}
