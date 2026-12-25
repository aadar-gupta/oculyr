import { apps, contactEmail, demoVideo, liveListing, meta, metaInstallLink } from './config.ts'
import { changeList, latestChanges } from './changelog.ts'
import { calculator } from './components/calculator.ts'
import { studioPreview } from './components/previews.ts'
import { details, guideCards, icon, img, install, link, list, openLive, openStudio, section, steps } from './components/fragments.ts'

export interface Page {
  title: string
  description: string
  category?: string
  body: string
  toc?: boolean
  draft?: boolean
}

const appLinks = () => `<div class="button-row">${openStudio()}${openLive()}</div>`
const liveImage = () => img('live-song.webp', 'Sample Live performance preview showing cue three of five and playback controls', 1280, 1280)
const timingGallery = `<div class="live-gallery">
  ${img('live-bpm.webp', 'Select BPM synchronization for a song', 1280, 1280)}
  ${img('live-bpm-setup.webp', 'Choose Set BPM or Tap sync', 1280, 1280)}
  ${img('live-set-bpm.webp', 'Adjust the tempo dial and confirm 120 BPM', 1280, 1280)}
</div>`
const studioImage = studioPreview
const studioNote = 'Sample Studio library preview. Demo content, not a live account.'
const liveNote = 'Sample Live performance preview. Demo content, not a device capture.'
const connectionSteps = [
  'In Live, choose <strong>Connect glasses</strong> to display a nine-character code. Keep this screen open.',
  'Sign in to your verified Studio account. Choose <strong>Connect glasses</strong> in the header or Settings and enter the code.',
  'Review the request and explicitly choose <strong>Approve account access</strong>. This grants read-only access to all saved files and folders in that account, not unsaved drafts.',
  'Return to Live, browse the saved library and open one text. Live downloads the complete text before you choose timing and start playback.',
] as const
const compatibility = `Oculyr Live is designed for <strong>Meta Ray-Ban Display</strong>. Displayless Ray-Ban Meta models cannot show wearable cues. Meta documents supported navigation with the right-temple touchpad and with Meta Neural Band. See the <a href="/guides/gestures">gesture guide</a> for app mappings and hardware verification status.`
const practice = '<pre class="practice">Take a breath.\nFind your rhythm.\nLet the moment carry you.\nStay in sync.</pre>'
const timingModes = [
  ['BPM', 'Set the tempo and beats per cue to advance on a configured musical interval.'],
  ['Time', 'Set a duration to advance cues at a consistent pace.'],
  ['Manual', 'Advance at your own pace with directional controls.'],
] as const

const faq = [
  ['How do I install Oculyr Live?', 'Use the Meta AI app’s developer installation path described in the <a href="/install">installation guide</a>.'],
  ['Which glasses work with Live?', compatibility],
  ['Do I need an account?', 'Studio requires a verified account. Approve read-only library access through Connect glasses in Studio. Live does not need a separate account sign-in and can remember its revocable connection.'],
  ['Do I need Meta Neural Band?', 'Meta provides a touchpad input path for the navigation and selection actions Live handles. Physical fallback testing for this release remains pending.'],
  ['What are the timing modes?', 'Song texts offer BPM and Manual. Speech texts offer Time and Manual. <a href="/guides/synchronization">Compare timing modes</a>.'],
  ['Can I connect with a QR code?', 'The current connection flow uses the nine-character code shown by Live and explicit approval in Studio. QR connection scanning is not available yet. The installation QR only adds the Live web app. See <a href="/guides/sharing">Connect glasses</a>.'],
  ['What does Oculyr cost?', 'Pricing has yet to be announced on this website.'],
  ['Does Live need an internet connection?', 'Connect online to approve access, browse the library and load a saved text. Once the complete text is in memory, playback can run offline while Live stays open. Reloading loses the loaded text, not necessarily the remembered connection; reconnect online to load it again.'],
  ['Where can I learn about privacy?', 'See the <a href="/privacy">privacy draft</a> and the <a href="/data-deletion">data deletion draft</a>.'],
] as const

const journey = [
  ['Write in Studio', 'Create a Song or Speech and turn your words into cues.', '/guides/studio'],
  ['Set the pace', 'Choose BPM, Time or Manual to suit the performance.', '/guides/synchronization'],
  ['Connect your glasses', 'Review and approve read-only library access in Studio.', '/guides/sharing'],
  ['Keep your words in sight', 'Browse saved writing in Live, load a text and begin.', '/guides/live'],
] as const

export const home: Page = {
  title: 'In sight. In sync.',
  description: 'Prepare lyrics, scripts and performance cues in Oculyr Studio. Bring them into your line of sight with Oculyr Live for Meta Ray-Ban Display.',
  body: `<section class="hero">
  <div class="wrap hero-inner"><div class="hero-copy"><p class="eyebrow"><span class="dot"></span> Studio to stage</p><h1>In sight.<br><span>In sync.</span></h1><p class="hero-description">Your words, your rhythm, your performance. Right in your line of sight.</p><div class="button-row">${install()}${openStudio()}</div></div>
  <div class="hero-image" role="img" aria-label="Illustration of the Oculyr Live library in a glasses lens">
    <img class="hero-frame" src="/images/glasses.webp" alt="">
    <img class="hero-lens" src="/images/live-view.webp" alt="" fetchpriority="high">
  </div>
  <div class="hero-note"><span>Designed for Meta Ray-Ban Display</span><span>Write. Organize. Perform.</span></div></div></section>
  <section class="wrap band" id="watch-demo" aria-labelledby="video-title"><div class="section-heading"><p class="eyebrow">Oculyr in action</p><h2 id="video-title">Watch Oculyr Demo.</h2><p>See Oculyr in action in the demo from the Oculyr YouTube channel. Explore the current Studio and Live guides below for today’s controls.</p></div>
    <div class="video-shell" data-video-shell><button type="button" class="video-consent" data-load-video data-video-url="${demoVideo.embed}" aria-describedby="video-privacy"><span class="video-play" aria-hidden="true">▶</span><span>Load Oculyr Demo from YouTube</span><small>No autoplay. You choose when to play.</small></button></div>
    <p class="micro" id="video-privacy">YouTube is not contacted until you load the player or follow the YouTube link. Loading the player connects to YouTube and is subject to its privacy practices.</p><div class="button-row">${link(demoVideo.url, 'Watch on YouTube')}${link('/getting-started', 'Explore the getting started guide')}</div></section>
  <section class="wrap band"><div class="section-heading"><p class="eyebrow">The Oculyr ecosystem</p><h2>Write here.<br>Perform there.</h2><p>Studio is where your words take shape. Live puts the cues you choose in your line of sight.</p></div>
  <div class="product-grid"><article class="product-card" id="live"><div class="product-art live-art">${liveImage()}</div><div class="product-copy"><p class="eyebrow">On your glasses</p><h3>Oculyr Live</h3><p class="micro">${liveNote}</p><p>Your saved library, in sight. Browse nested folders, load a complete text and perform with BPM, Time or Manual timing.</p><ul class="product-highlights"><li>Revocable, read-only account connection</li><li>Local playback after the full text loads</li><li>Tools for Help, Settings and surroundings</li></ul><div class="button-row">${link('/live', 'Discover Live')}${openLive()}</div><a class="text-link product-updates" href="/changelog#live">What’s new in Live →</a></div></article>
  <article class="product-card" id="studio"><div class="product-art studio-art">${studioImage()}</div><div class="product-copy"><p class="eyebrow">On your screen</p><h3>Oculyr Studio</h3><p class="micro">${studioNote}</p><p>A home for your words. Write Songs and Speeches, arrange nested folders and save exactly the text you choose.</p><ul class="product-highlights"><li>Inline titles and desktop folder dragging</li><li>Per-text Save; confirmed text moves save that text</li><li>Explicit glasses approval and device management</li></ul><div class="button-row">${link('/studio', 'Discover Studio')}${link(apps.studio, 'Launch Studio')}</div><a class="text-link product-updates" href="/changelog#studio">What’s new in Studio →</a></div></article></div></section>
  <section class="wrap band updates-band" id="updates" aria-labelledby="updates-title"><div class="section-heading"><p class="eyebrow">Built, improved, documented</p><h2 id="updates-title">The latest in Oculyr.</h2><p>Follow Studio and Live as they evolve. Dated development notes, grounded in the source history.</p></div>${latestChanges()}</section>
  <section class="tech-band"><div class="wrap band"><div class="section-heading"><p class="eyebrow">Oculyr Sync</p><h2>Find your timing.</h2></div><div class="mode-grid">${timingModes.map(([name, text]) => `<article>${icon(name === 'BPM' ? 'audio-lines' : name === 'Time' ? 'timer' : 'move-right')}<h3>${name}</h3><p>${text}</p></article>`).join('')}</div><a class="text-link" href="/guides/synchronization">Explore synchronization →</a></div></section>
  <section class="wrap band" id="how-it-works"><div class="section-heading"><p class="eyebrow">How it works</p><h2>From first draft to first cue.</h2></div><ol class="journey">${journey.map(([name, text, href]) => `<li><a href="${href}"><h3>${name}</h3><p>${text}</p><span aria-hidden="true">↗</span></a></li>`).join('')}</ol></section>
  <section class="feature-band"><div class="wrap band"><p class="eyebrow">For your next performance</p><h2>Stay with the moment.</h2><p>Keep the next lyric, line or speaking cue close through rehearsals and live events.</p><ul class="chips">${['Singers', 'Rappers', 'Musicians', 'Public speakers', 'Presenters', 'Content creators', 'Rehearsals', 'Live events'].map(item => `<li>${item}</li>`).join('')}</ul></div></section>
  <section class="wrap band split"><div><p class="eyebrow">Wearable controls</p><h2>Move through your cues.</h2><p>Use a Neural Band pinch or touchpad tap for Select. Directional input moves focus or adjusts a timing control.</p>${link('/guides/gestures', 'See the gesture guide')}</div><div class="compat"><h3>Built for a display.</h3><p>${compatibility}</p>${link('/install', 'Check compatibility')}</div></section>
  <section class="wrap band faq-home"><div class="section-heading"><h2>Good to know.</h2></div>${details(faq.slice(0, 5))}<p><a class="text-link" href="/faq">All frequently asked questions →</a></p></section>
  <section class="closing"><div class="wrap"><h2>Ready when you are.</h2><div class="button-row">${install()}${openStudio()}${openLive()}</div><a class="text-link" href="/getting-started">Getting started guide →</a></div></section>`,
}

export const pages: Record<string, Page> = {
  live: {
    category: 'On your glasses', title: 'Oculyr Live', description: 'Run lyrics, speeches and performance cues on Meta Ray-Ban Display.',
    body: `<div class="button-row">${link('/install', 'Install Live', 'primary')}${openLive()}${link(liveListing, 'View on MetaGlassApps')}</div><p class="micro">MetaGlassApps is a third-party app directory, not a Meta-operated store or an endorsement.</p>
    <figure class="product-figure">${liveImage()}<figcaption>${liveNote}</figcaption></figure>
    ${section('See the words you prepared', '<p>Live loads one complete text and shows its cues on a wearable display. Use it for lyrics, rehearsal notes, presenter scripts and other short prompts.</p>')}
    ${section('Connect once, choose what to perform', steps(connectionSteps))}
    ${section('Run a performance', '<p>Open a saved Song for BPM or Manual, or a Speech for Manual or Time. Confirm timing when prompted. On the focused Manual cue, Right advances and Left reviews. Select on the cue pauses playback and opens Performance controls; choose Resume to continue.</p><p>Home or End session clears the loaded performance without disconnecting your account. Choose another saved text from the library when you are ready.</p>')}
    ${section('Your library, one folder at a time', '<p>Browse immediate subfolders and texts, load more items explicitly and use Parent folder to go up the hierarchy. Refresh library reads saved changes; it never uploads local timing adjustments. Unsaved Studio drafts are not included.</p>')}
    ${section('Shape the display', '<p>Open Tools for Settings, screen-specific Help and light/dark surroundings. Adjust cue layout, text size, alignment and colour in Live. Longer saved cues fit through supported smaller text styles; exceptionally large text can be visually abbreviated without changing the saved writing. Surroundings changes app contrast, not hardware brightness.</p>')}
    ${section('Remember access, not private writing', '<p>Live can remember a revocable read-only connection. Saved lists, downloaded writing and playback state remain in memory. Once a complete text has loaded, playback works offline while the app stays open. Reloading loses that text; go online to load it again. Disconnect in Live or revoke access in Studio to stop future reads; neither can erase a copy already downloaded offline.</p>')}
    ${section('Supported hardware', `<p>${compatibility}</p>`)}<div class="button-row">${link('/guides/live', 'Read the Live guide')}${link('/changelog#live', 'Live changelog')}</div>`,
  },
  studio: {
    category: 'On your screen', title: 'Oculyr Studio', description: 'Write, organize and save performance texts. Approve read-only access for your glasses without saving unrelated drafts.',
    body: `<div class="button-row">${link(apps.studio, 'Open Studio', 'primary')}${link('/guides/studio', 'Learn how to use Studio')}</div>
    <div class="product-detail"><div>
    ${section('Write cue by cue', '<p>Create a Song or Speech and type or paste into the multiline editor. Each new line becomes a cue. Give the text a name and organize it in your library.</p>')}
    ${section('Set timing before you go', '<p>Save a default mode and settings for the text. Songs can use BPM and beats per cue. Speeches can use a fixed duration. Manual is available for both.</p>')}
    ${section('Keep your library in order', '<p>Browse nested folders with ancestry breadcrumbs. Open items from their cards, edit a title independently, or browse destinations in Move. On desktop, drag a folder onto another folder or an ancestor breadcrumb. Move remains available for keyboard and touch.</p>')}
    ${section('Save one text, not every draft', '<p>Save text persists only the selected text’s writing and settings. Confirming a text move also saves that text, including its pending edits; the dialog explains this before confirmation. Other drafts stay unsaved. Folder creation, renaming and moves synchronize separately and never save writing. Failures remain visible for explicit recovery.</p>')}
    ${section('Approve your glasses explicitly', '<p>Choose Connect glasses, enter the code shown by Live, review access and approve. Your glasses can then browse all saved files and folders with read-only access. Connecting does not save drafts. Rename or revoke a connection from Settings.</p>')}
    </div><figure>${studioImage()}<figcaption>${studioNote}</figcaption></figure></div><div class="button-row">${link('/guides/sharing', 'Connect your glasses')}${link('/changelog#studio', 'Studio changelog')}</div>`,
  },
  install: {
    category: 'Setup', title: 'Install Oculyr Live', description: 'Check hardware compatibility and add Oculyr Live using Meta’s supported web app setup.',
    toc: true,
    body: `${section('Check compatibility', `<p>${compatibility}</p><p>Pair your glasses in the Meta AI mobile app and follow its software-update prompts. Use an internet connection for initial loading, Studio sign-in and content transfer.</p>`)}
    ${section('Add Live to the glasses', `<p>Follow Meta’s current web app installation instructions for developer testing, including account verification and Developer Mode requirements. Public Explore listing status for Oculyr remains unverified. Menu labels can vary by Meta AI version.</p>${steps(['Follow the current <a href="' + meta.setup + '">Meta Web Apps documentation</a> to prepare your glasses and Meta AI app.', 'In Meta AI, open the web app connection controls and add a web app.', 'Enter <code>' + apps.live + '</code>. Review and confirm the addition, then open Live from the glasses’ app grid.'])}<p>The public installation QR adds the Live web app. It does not approve access to your Studio account or transfer private writing.</p><figure class="install-qr">${img('install-qr.png', 'Meta AI setup QR for Oculyr Live', 410, 410)}<figcaption>Installation link only. Use Meta’s supported QR workflow and review the Oculyr Live name and URL before confirming.</figcaption></figure><div class="button-row">${link(metaInstallLink, 'Add Live in Meta AI', 'primary')}${openLive()}${link(meta.help, 'Meta setup FAQ')}</div>`)}
    ${section('Open Studio', `<p>Create or sign in to a verified Studio account to open the workspace.</p>${openStudio()}`)}
    ${section('Prepare a text', '<p>Choose New text, give it a name, choose Song or Speech and paste or type your words. Use one line per cue. Set the available playback mode and choose Save text.</p>')}
    ${section('Find the app listing', `<p>Oculyr Live is listed on MetaGlassApps, a third-party app directory. This listing is separate from Meta’s own review or store availability. Follow Meta’s current setup requirements for your device.</p>${link(liveListing, 'Oculyr Live on MetaGlassApps')}`)}
    ${section('Connect Studio and Live', steps(connectionSteps) + '<p><a href="/guides/sharing">Review account linking and code troubleshooting</a>.</p>')}
    ${section('Start a performance', '<p>After Live loads the text, choose the mode and confirm timing if prompted. In Manual, use Right on the focused cue to advance. Select on the cue pauses playback and opens controls. Choose Resume to continue. End the session when finished.</p><p><a href="/getting-started">Walk through your first performance</a> or <a href="/support">troubleshoot installation</a>.</p>')}`,
  },
  'getting-started': {
    category: 'First performance', title: 'Getting started', description: 'Prepare a four-line practice text and take it from Studio to Live.',
    toc: true,
    body: `${appLinks()}
    ${section('Know the two apps', '<p>Studio is your writing and timing workspace. Live connects with read-only access to your saved library, then loads one complete text for independent playback.</p>')}
    ${section('Check and install your glasses', '<p>Pair Meta Ray-Ban Display in Meta AI and follow the <a href="/install">installation steps</a>. Open Live and choose Connect glasses, unless an existing connection has already restored your library.</p>')}
    ${section('Create your first text', `<p>Sign in to Studio, select <strong>New text</strong>, name it First Light and choose Speech. Paste these four lines into the editor.</p>${practice}<p>Studio should show four cues. Choose Save text to store it in your library.</p>`)}
    ${section('Choose timing', '<p>Choose Manual for the first run. For a paced run, choose Time and enter five seconds per cue. Save the text again. For a Song, choose BPM and set tempo and beats per cue.</p>')}
    ${section('Connect and open your text', steps(connectionSteps) + '<p>Open First Light in Live and choose Manual for your first run.</p>')}
    ${section('Navigate your first performance', '<p>Put focus on the displayed cue. With Neural Band, pinch index finger and thumb to select. With the glasses touchpad, use a single-finger tap to select. Select opens performance controls. Use the rightward band swipe or forward touchpad swipe to advance the focused Manual cue.</p><p>Open the <a href="/guides/gestures">gesture reference</a> for previous and next controls.</p>')}
    ${section('Pause, restart or finish', '<p>To pause playback, select the focused cue. Choose Resume in performance controls to continue. After the last cue, choose Restart to return to the first cue. Home or End session clears the loaded text.</p>')}
    ${section('Troubleshoot', '<p>If the connection code expires, start a fresh connection request in Live. If approval is uncertain, use Studio’s explicit status controls before trying again. If timing looks wrong, check the text type and mode, then review <a href="/guides/synchronization">timing</a> or <a href="/support">support</a>.</p>')}${appLinks()}`,
  },
  guides: { category: 'Resources', title: 'User guides', description: 'Learn Studio, Live, synchronization, wearable gestures and read-only account linking.', body: guideCards() },
  'guides/studio': {
    category: 'User guide', title: 'Using Studio', description: 'Create and save texts, organize nested folders, configure timing and approve read-only glasses access.',
    toc: true,
    body: `${openStudio()}
    ${section('Create or recover an account', '<p>On the Studio sign-in screen choose Create account, enter your email and password, then follow the confirmation email. Return to Sign in. Use Forgot password? if you lose access. The library opens after authentication.</p>')}
    <figure class="product-figure">${img('studio-sign-in.webp', 'Studio sign-in page with email and password fields', 1080, 583)}<figcaption>Studio sign-in</figcaption></figure>
    ${section('Create, edit and rename a text', `<p>Select New text, edit the title and choose Song or Speech. Type or paste plain text into <strong>Lyrics or script</strong>. One newline makes a cue. Blank lines can create pauses. Open Line timing (optional) to set beats for a Song cue or seconds for a Speech cue. Leave the field blank to use the text defaults. Saved-library playback accepts longer cues and fits them visually without changing your writing.</p><figure class="narrow-figure">${studioImage()}<figcaption>${studioNote}</figcaption></figure>`)}
    ${section('Browse and organize your library', '<p>Each folder shows its immediate subfolders and texts. Use the breadcrumb to return to an ancestor or Text library. New text and New folder create items in the current location. Search applies to that location. Click or tap a card background to open it; its title and action controls work independently.</p><p>Click, tap or focus a title to edit. Enter or blur applies, Escape cancels, and Enter/F2 restarts editing. Text titles remain drafts until you save that text or confirm a text move. Folder names synchronize independently.</p>')}
    ${section('Move a text or folder', '<p>Choose Move, browse immediate destination folders and use breadcrumbs to go up, then confirm Move here. Moving a text saves that text’s pending writing and settings as well as the new location. Other drafts stay unsaved. Cancelling or browsing destinations saves nothing.</p><p>Desktop folder dragging is an optional shortcut: drag from the card background onto another folder or an ancestor/root breadcrumb. Use Move with keyboard or touch. Folder moves never save writing, and self/descendant moves are unavailable. Failed operations show feedback and require explicit recovery rather than automatic retries.</p>')}
    ${section('Favourites and deletion', '<p>Use the star to mark a favourite, then Save text to persist it. Use the selected text’s delete action and confirm its title to remove it. Folder deletion is non-recursive: remove or move subfolders first. Deleting a leaf folder unfiles its direct texts without deleting their writing.</p>')}
    ${section('Set synchronization', '<p>In Oculyr Sync choose BPM or Manual for a Song, or Manual or Time for a Speech. Adjust BPM, beats per cue, optional count-in and start offset where shown. Tap to sync measures multiple taps. Confirm the measurement to use it, or reset and tap again. <a href="/guides/synchronization">See limits and examples</a>.</p>')}
    ${section('Save the selected text', '<p>Select Save text and wait for its saved status. Saving one text never saves other dirty texts. Newer edits made while a save is in flight remain unsaved until the next explicit Save. Confirmed text moves are the only move-triggered save exception; normal typing and navigation do not autosave writing.</p><p>If a save fails or there is a version conflict, keep the tab open and export your drafts before reloading. Resolve the account or version issue before retrying.</p>')}
    ${section('Connect glasses', steps(connectionSteps) + '<p>Connecting, entering a code or approving access never saves writing. Live sees the acknowledged saved library only. Manage connected glasses from Settings; authorization is not the same as the device being online.</p><p><a href="/guides/sharing">Read the account-linking guide</a>.</p>')}
    ${section('Account and appearance', '<p>Use the Settings cog for account settings. Use the theme control to change the Studio appearance. Check your login before editing if the workspace reports an authentication or configuration problem.</p>')}${openStudio()}`,
  },
  'guides/live': {
    category: 'User guide', title: 'Using Live', description: 'Connect to your saved library, load a complete text and control playback on a wearable display.',
    toc: true,
    body: `${openLive()}
    ${section('Connect to your saved library', steps(connectionSteps) + '<p>If Live remembers an existing connection, it validates that connection online before showing the library. No separate account login is required on the glasses.</p>')}
    ${section('Browse and load a text', '<p>Root shows root folders and unfiled texts. Each folder shows immediate subfolders and direct texts, with separate controls to load more items. Use Back for recent navigation or the named Parent folder destination to move up. An unavailable folder offers explicit recovery rather than silently showing unrelated items.</p><p>Open one saved text to download its complete snapshot. Use Refresh library for newly saved changes. Editing in Studio later does not rewrite a performance already loaded in Live.</p>')}
    ${section('Choose synchronization and timing', '<p>Select the available mode for the text type. Review the saved value on the timing dial. Move left or right to adjust. Open Options for Tap sync or Advanced, then select the circular checkmark to confirm and start playback. A configured count-in prepares you before the first cue.</p>' + timingGallery)}
    ${section('Control playback', `<p>After Manual starts, focus the cue. Right advances and Left reviews the previous cue. Select on the focused cue pauses playback and opens Performance controls in every mode. Choose Resume to continue, Adjust BPM or Adjust time to revisit automatic timing, or Use Manual or an available automatic mode to switch.</p><figure class="narrow-figure">${liveImage()}<figcaption>${liveNote}</figcaption></figure>`)}
    ${section('Tools and display', '<p>Tools groups Settings, contextual Help and light/dark surroundings. Settings offers Layout, Text size, Alignment, Text colour and visibility of Progress, Cue counter, Timing indicator and Playback status. Surroundings changes contrast, not physical display brightness. Opening settings or help pauses playback; return and explicitly resume when ready.</p><p>Current cues fit through supported readable sizes. Adjacent previews visually shorten after 80 Unicode characters. At the smallest readable size an exceptionally large current cue may be visually abbreviated, but the full saved writing remains unchanged.</p>')}
    ${section('Restart, exit and recover', '<p>After playback finishes, choose Restart to return to the beginning. Home or End session clears the current text and local adjustments, not the account connection. Once a complete snapshot has loaded, playback works offline while Live stays open. Reloading or closing loses that performance; go online to browse and load a text again.</p>')}
    ${section('Disconnect and remembered access', '<p>Live may remember only its read-only connection credential and minimal device/account binding. Ordinary browser storage is not hardware-protected and can be read by same-origin JavaScript. Private library listings, texts and playback are never stored there. Storage can fail or be cleared; Live reports when it cannot remember access.</p><p>Disconnect in Live or revoke the connection in Studio to stop future authorized reads. Neither can erase a copy already downloaded to an offline device. Live reports an unconfirmed offline revocation instead of claiming success.</p>')}
    ${section('Before you go on', list(['Confirm the right text and first cue.', 'Check mode, timing and count-in.', 'Test Select and directional input.', 'Set a readable layout and text size.', 'Know where to find the performance controls and Home.']))}${openLive()}`,
  },
  'guides/synchronization': {
    category: 'User guide', title: 'Synchronization', description: 'Calculate cue duration and choose BPM, Time or Manual timing.',
    toc: true,
    body: `${section('BPM mode', '<p>Set a tempo for the Song and choose how many beats to spend on each cue. The configured clock advances the cues. It does not listen to audio or detect the beat.</p><p><strong>Cue duration in seconds = 60 ÷ BPM × beats per cue.</strong> At 120 BPM, four beats take two seconds. BPM is 1–300, displayed as a whole number. Beats per cue can be fractional.</p>' + calculator())}
    ${section('Time mode', '<p>Choose an interval for Speech. Five seconds per cue advances every five seconds. The supported duration is 1–600 seconds. The standard dial offers 1–59 seconds and 1–10 whole minutes. Use Advanced for exact entry.</p>')}
    ${section('Manual mode', '<p>With the cue focused, use Right to advance or Left to review a cue. Use Manual for speeches, flexible pacing and performances with unpredictable timing.</p>')}
    ${section('Tap to sync', '<p>Open Tap sync in the timing controls. Tap at a steady pace at least four times. Oculyr averages up to eight recent valid intervals and shows stability before confirmation. Select the confirmation control to apply the measurement or reset to begin again. Use the dial or Advanced to fine-tune it.</p>')}
    ${section('Adjust if the pace drifts', '<p>Check BPM and beats per cue together, or confirm seconds in Time mode. Review per-cue overrides and offsets. Use Manual if the pace changes often.</p>')}
    <a href="/#watch-demo">Watch Oculyr Demo</a>`,
  },
  'guides/gestures': {
    category: 'User guide', title: 'Wearable gestures', description: 'Compare Neural Band and touchpad controls for Oculyr Live.',
    toc: true,
    body: `${section('Select and go back', `<div class="gesture-art"><figure><svg viewBox="0 0 220 110" role="img" aria-label="Two fingers meet at a pinch point"><path d="M22 86 Q48 90 86 57 Q103 40 110 51 M22 28 Q56 20 87 42 Q100 50 110 51" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><circle cx="118" cy="51" r="5" fill="currentColor"/></svg><figcaption>Neural Band · pinch to select</figcaption></figure><figure><svg viewBox="0 0 220 110" role="img" aria-label="A fingertip taps the glasses temple"><path d="M34 70 L185 54 Q196 54 200 69 L64 86 Z M116 14 L121 45" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><circle cx="122" cy="56" r="4" fill="currentColor"/></svg><figcaption>Right-temple touchpad · tap to select</figcaption></figure></div>
    <table><thead><tr><th scope="col">Action</th><th scope="col">Neural Band</th><th scope="col">Glasses touchpad</th><th scope="col">In Live</th></tr></thead><tbody>
    <tr><th scope="row">Select</th><td>Index finger–thumb pinch</td><td>Single-finger tap</td><td>Activate the focused control. On the cue, pause and open Performance controls. Select Resume there to continue.</td></tr>
    <tr><th scope="row">Back</th><td>Middle finger–thumb pinch</td><td>Two-finger tap</td><td>Follow browser history or return through the native exit boundary.</td></tr>
    <tr><th scope="row">Direction</th><td>Swipe left, right, up or down</td><td>Swipe backward or forward for Left/Right, and up or down where supported</td><td>Move focus horizontally or vertically when controls are available. On a focused Manual cue, Left/Right move by one cue.</td></tr>
    </tbody></table>`)}
    ${section('Adjust timing and operate controls', '<p>Use discrete Left/Right on the timing dial to adjust the value. Live deliberately leaves wearable input in its default Select/directional mode rather than opting the whole page into optional continuous drag. Ordinary browser mouse/touch dragging remains local to the dial. Use Select repeatedly in Tap sync to record taps, then confirm or reset.</p><p>During performance, Select the focused cue to pause and open controls. Use them to resume, adjust timing or restart. Home or End session clears the loaded performance while retaining the account connection.</p>')}
    ${section('Hardware verification', `<p>The default-input-mode change is a targeted mitigation, not proof that the reported physical Select/scroll issue is resolved. After updating, fully close Live and cold reopen, not just hide the display; this loses the in-memory performance. Retest index–thumb Select, thumb swipe and middle–thumb Back. The native shell owns Home and hide-display behavior. Browser tests do not certify gesture recognition or the touchpad-only journey. <a href="${meta.input}">Read Meta input and navigation documentation</a>.</p>`)}`,
  },
  'guides/sharing': {
    category: 'User guide', title: 'Connect glasses to Studio', description: 'Explicitly approve revocable, read-only access to all saved texts and folders in your Studio account.',
    toc: true,
    body: `${section('Approve read-only library access', steps(connectionSteps))}
    ${section('Understand what you approve', '<p>Approval covers all saved files and folders in that verified account, not just the open text. It is read-only: Live cannot edit or save writing. Unsaved drafts are excluded, and code lookup or account approval never saves them. A device name is not proof of identity; verify the request you initiated.</p>')}
    ${section('Code expiry and uncertain approval', '<p>The nine-character connection code expires after ten minutes. It locates a request, but cannot authorize access without verified-account approval and Live’s independent proof. Keep Live open while approving. For an expired code, explicitly create a fresh connection request.</p><p>If approval is uncertain, use Check approval status in Studio or revoke the pending connection. Do not repeatedly approve an unknown outcome. Closing the popup is not revocation.</p>')}
    ${section('Manage or disconnect glasses', '<p>Use Studio Settings to refresh the device list, rename a connection or confirm revocation. In Live, Disconnect glasses clears connection and loaded-content state and attempts revocation. Offline revocation may remain unconfirmed. Revocation blocks future reads; it cannot erase text already downloaded for offline playback.</p>')}
    ${section('What survives reload', '<p>Live can remember a revocable credential for this connection. It validates access online before restoring a library. Lists, downloaded writing and the performance remain in memory and are lost on reload. Home or End session clears the performance without disconnecting.</p>')}
    ${section('Installation QR and older versions', '<p>The installation QR only adds the app; it does not grant account access. QR connection scanning is not available in the current app. The explicit compatibility receiver and older one-text delivery records use separate codes and authority, not the normal Connect glasses flow. Keep any older sharing QR private and use retained Studio status/cancel controls for unresolved legacy delivery.</p>')}${appLinks()}`,
  },
  support: {
    category: 'Resources', title: 'Support', description: 'Find help with installation, saved-library access, timing, gestures and accounts.',
    body: `${section('Installation and launcher', details([
      ['Live won’t install or appear', 'Check that you have Meta Ray-Ban Display paired to Meta AI. Review the <a href="/install">manual installation path</a> and verify the exact Live URL in App connections.'],
      ['The icon looks different', 'Compare the launcher after reopening Live with Meta’s current web app setup requirements. Icon rendering depends on Meta’s runtime.'],
    ]))}
    ${section('Texts and timing', details([
      ['My saved text or folder is missing', 'Save the selected text in Studio and wait for acknowledgement. Browse its current folder in Live and choose Refresh library. Unsaved drafts are not included. Review <a href="/guides/sharing">account linking</a> if access has not been approved.'],
      ['A connection or QR code doesn’t work', 'Use the nine-character code from Connect glasses, not an older one-text session code. Installation QR links add the app but do not authorize your library. QR connection scanning is not yet available. For uncertain approval, check status or revoke explicitly rather than approving repeatedly.'],
      ['Cues advance too fast or slowly', 'Check the mode, BPM and beats per cue or seconds per cue. Use the <a href="/guides/synchronization">timing calculator</a>.'],
    ]))}
    ${section('Glasses controls', details([
      ['Neural Band or touchpad doesn’t respond', 'Check which control has focus and match the action to the <a href="/guides/gestures">gesture guide</a>. After an input-mode update, fully close Live and cold reopen. This loses the loaded performance; it is not a hardware-verified fix.'],
      ['A cue is hard to read', 'Open Tools → Settings in Live and choose a readable size and layout. If you edit writing in Studio, Save text and load a fresh snapshot from the Live library. Longer cues fit visually; saved writing is not truncated.'],
    ]))}
    ${section('Account and privacy', details([
      ['I can’t sign in', 'Use Studio’s password reset flow with the address used for registration. Check for the confirmation or reset email before retrying.'],
      ['I want to delete my account', 'Read the <a href="/data-deletion">data deletion draft</a> for available self-service actions and request status.'],
    ]))}
    <p>If the issue persists, <a href="/contact">contact Oculyr</a>. Include device/software details, steps and visible error text, with private codes and script content removed.</p>`,
  },
  faq: { category: 'Resources', title: 'Frequently asked questions', description: 'Answers about installation, devices, accounts, pricing and playback.', body: details(faq) },
  contact: {
    category: 'Oculyr', title: 'Contact', description: 'Contact Oculyr for product questions, Studio and Live support, feedback, privacy and account requests.',
    body: `<section class="contact-card"><h2>Let’s talk Oculyr.</h2><p>Questions, feedback or something not working in Studio or Live? Email us.</p><a class="contact-email" href="mailto:${contactEmail}">${contactEmail}</a><p class="micro">Your email app opens when you choose this link. This website does not collect or submit a contact form.</p></section>
    ${section('Support and feedback', '<p>Tell us whether you are using Studio or Live, your browser or glasses software version, what you expected and the steps that led to the issue. Screenshots with private details removed can help. You can also check the <a href="/support">support centre</a> and <a href="/guides">user guides</a>.</p>')}
    ${section('Privacy and account requests', '<p>Use the same address for privacy questions or an account-deletion request. Sending an email does not automatically delete an account; ownership verification and follow-up may be required. See the <a href="/data-deletion">data deletion draft</a> for current instructions.</p>')}
    ${section('Keep private information private', '<p>Do not send passwords, authentication links, pairing codes, credentials, private QR codes or private writing. Remove personal details from screenshots and recordings before attaching them. No response-time guarantee is offered.</p>')}`,
  },
  changelog: {
    category: 'Resources', title: 'Changelog', description: 'What’s new in Studio and Live.',
    body: `<nav class="changelog-nav" aria-label="Product changelogs"><a class="button" href="#studio">Studio updates</a><a class="button" href="#live">Live updates</a></nav>
      <div class="release-grid">
        <section id="studio" aria-labelledby="studio-changes"><h2 id="studio-changes">Oculyr Studio</h2>${changeList('studio')}</section>
        <section id="live" aria-labelledby="live-changes"><h2 id="live-changes">Oculyr Live</h2>${changeList('live')}</section>
      </div>
      <p class="micro">Dates reflect source commits, not independently verified deployment dates. Browser tests don’t verify behavior on glasses.</p>`,
  },
}
