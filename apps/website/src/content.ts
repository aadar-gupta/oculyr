import { apps, meta, metaInstallLink } from './config.ts'
import { calculator, demo } from './components/demo.ts'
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
const liveImage = () => img('live-5.webp', 'Oculyr Live performance view with a current cue, adjacent cue and progress indicator', 600, 600)
const studioImage = () => img('studio-editor.webp', 'Earlier Studio build showing the First Light practice text in the multiline editor', 560, 1461)
const studioNote = 'Editor capture from an earlier build. Use the Studio guide for current controls.'
const liveNote = 'Live application capture shown against a simulated background.'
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
  ['Do I need an account?', 'Studio requires a verified account. Live starts a temporary session and receives a text from Studio without a separate Live sign-in.'],
  ['Do I need Meta Neural Band?', 'Meta provides a touchpad input path for the navigation and selection actions Live handles. Physical fallback testing for this release remains pending.'],
  ['What are the timing modes?', 'Song texts offer BPM and Manual. Speech texts offer Time and Manual. <a href="/guides/synchronization">Compare timing modes</a>.'],
  ['Can I share a text with a QR code?', 'The current workflow uses the nine-character session code shown by Live. See the <a href="/guides/sharing">sharing guide</a>.'],
  ['What does Oculyr cost?', 'Pricing has yet to be announced on this website.'],
  ['Does Live need an internet connection?', 'Use an internet connection for setup and delivery. Once Live has the entire text in memory, playback runs locally within that session. Reopening or reloading requires a new transfer.'],
  ['Where can I learn about privacy?', 'See the <a href="/privacy">privacy draft</a> and the <a href="/data-deletion">data deletion draft</a>.'],
] as const

const journey = [
  ['Write in Studio', 'Create a Song or Speech and turn your words into cues.', '/guides/studio'],
  ['Set the pace', 'Choose BPM, Time or Manual to suit the performance.', '/guides/synchronization'],
  ['Send to Live', 'Start a Live session and enter its code in Studio.', '/guides/sharing'],
  ['Keep your words in sight', 'Confirm your settings and bring up the first cue.', '/guides/live'],
] as const

export const home: Page = {
  title: 'In sight. In sync.',
  description: 'Prepare lyrics, scripts and performance cues in Oculyr Studio. Bring them into your line of sight with Oculyr Live for Meta Ray-Ban Display.',
  body: `<section class="hero"><div class="hero-image"><img src="/images/glasses.webp" srcset="/images/glasses-small.webp 760w, /images/glasses.webp 1500w" sizes="(max-width: 720px) 100vw, 70vw" width="1500" height="1000" alt="Concept photograph of black display glasses with mint rim lighting" fetchpriority="high"></div>
  <div class="wrap hero-inner"><div class="hero-copy"><p class="eyebrow"><span class="dot"></span> Studio to stage</p><h1>In sight.<br><span>In sync.</span></h1><p class="hero-description">Your words, your rhythm, your performance. Right in your line of sight.</p><div class="button-row">${install()}${openStudio()}</div></div>
  <div class="hero-note"><span>Designed for Meta Ray-Ban Display</span><span>Concept imagery</span></div></div></section>
  <section class="wrap band"><div class="section-heading"><p class="eyebrow">The Oculyr ecosystem</p><h2>Write here.<br>Perform there.</h2><p>Studio is where your words take shape. Live puts the cues you choose in your line of sight.</p></div>
  <div class="product-grid"><article class="product-card"><div class="product-art live-art">${liveImage()}</div><div class="product-copy"><p class="eyebrow">On your glasses</p><h3>Oculyr Live</h3><p class="micro">${liveNote}</p><p>Follow lyrics, scripts and performance cues on a compatible wearable display. Keep your attention on the performance.</p><div class="button-row">${link('/live', 'Discover Live')}${openLive()}</div></div></article>
  <article class="product-card"><div class="product-art studio-art">${studioImage()}</div><div class="product-copy"><p class="eyebrow">On your screen</p><h3>Oculyr Studio</h3><p class="micro">Studio editor capture from an earlier build.</p><p>Write or paste a text, organize it into cues, save the timing and send a saved copy to Live.</p><div class="button-row">${link('/studio', 'Discover Studio')}${link(apps.studio, 'Launch Studio')}</div></div></article></div></section>
  <section class="tech-band"><div class="wrap band"><div class="section-heading"><p class="eyebrow">Oculyr Sync</p><h2>Find your timing.</h2></div><div class="mode-grid">${timingModes.map(([name, text]) => `<article>${icon(name === 'BPM' ? 'audio-lines' : name === 'Time' ? 'timer' : 'move-right')}<h3>${name}</h3><p>${text}</p></article>`).join('')}</div><a class="text-link" href="/guides/synchronization">Explore synchronization →</a></div></section>
  <section class="wrap band" id="demo"><div class="section-heading"><p class="eyebrow">Interactive demonstration</p><h2>See what a cue feels like.</h2><p>Try original practice text on a 600 × 600 wearable canvas. On the glasses, the modes available depend on the type of text.</p></div>${demo()}</section>
  <section class="wrap band" id="how-it-works"><div class="section-heading"><p class="eyebrow">How it works</p><h2>From first draft to first cue.</h2></div><ol class="journey">${journey.map(([name, text, href]) => `<li><a href="${href}"><h3>${name}</h3><p>${text}</p><span aria-hidden="true">↗</span></a></li>`).join('')}</ol></section>
  <section class="feature-band"><div class="wrap feature"><figure>${img('stage.webp', 'Concept illustration of a singer performing with display glasses under stage lighting', 960, 864)}<figcaption>Concept imagery</figcaption></figure><div><p class="eyebrow">Designed for real performances</p><h2>Stay with the moment.</h2><p>Keep the next lyric, line or speaking cue close through rehearsals and live events.</p><ul class="chips">${['Singers', 'Rappers', 'Musicians', 'Public speakers', 'Presenters', 'Content creators', 'Rehearsals', 'Live events'].map(item => `<li>${item}</li>`).join('')}</ul></div></div></section>
  <section class="wrap band split"><div><p class="eyebrow">Wearable controls</p><h2>Move through your cues.</h2><p>Use a Neural Band pinch or touchpad tap for Select. Directional input moves focus or adjusts a timing control.</p>${link('/guides/gestures', 'See the gesture guide')}</div><div class="compat"><h3>Built for a display.</h3><p>${compatibility}</p>${link('/install', 'Check compatibility')}</div></section>
  <section class="wrap band faq-home"><div class="section-heading"><h2>Good to know.</h2></div>${details(faq.slice(0, 5))}<p><a class="text-link" href="/faq">All frequently asked questions →</a></p></section>
  <section class="closing"><div class="wrap"><h2>Ready when you are.</h2><div class="button-row">${install()}${openStudio()}${openLive()}</div><a class="text-link" href="/getting-started">Getting started guide →</a></div></section>`,
}

export const pages: Record<string, Page> = {
  live: {
    category: 'On your glasses', title: 'Oculyr Live', description: 'Run lyrics, speeches and performance cues on Meta Ray-Ban Display.',
    body: `<div class="button-row">${link('/install', 'Install Live', 'primary')}${openLive()}${openStudio()}</div>
    <figure class="product-figure">${liveImage()}<figcaption>${liveNote}</figcaption></figure>
    ${section('See the words you prepared', '<p>Live loads one complete text and shows its cues on a wearable display. Use it for lyrics, rehearsal notes, presenter scripts and other short prompts.</p>')}
    ${section('Run a performance', steps(['Open Live and select <strong>Start session</strong>.', 'Enter the displayed code in the text’s <strong>Send to Live</strong> dialog in Studio.', 'Choose the synchronization method. Song supports BPM or Manual. Speech supports Manual or Time.', 'Confirm timing when prompted. Use BPM adjustment, tap sync or a set duration as appropriate.', 'Use Right to advance a focused Manual cue and Left to review. Select on the cue opens performance controls and pauses playback. Choose Resume to return.', 'Choose Home or End session when you’re finished. Start a new session to receive the text again.']))}
    <div class="product-grid live-gallery">
    <figure>${img('live-3.webp', 'Live synchronization selection screen with Time focused', 600, 600)}<figcaption>Synchronization selection</figcaption></figure>
    <figure>${img('live-4.webp', 'Live cue duration dial set to four seconds', 600, 600)}<figcaption>Cue duration adjustment</figcaption></figure>
    </div>
    ${section('Shape the display', '<p>Adjust cue layout, text size, alignment and colour in Live. Show or hide progress, cue count, timing and playback status. Timing settings and display changes are scoped to the current session.</p>')}
    <figure class="product-figure">${img('speaker.webp', 'Concept photograph of a speaker wearing display glasses on a dim stage', 1080, 720)}<figcaption>Concept imagery</figcaption></figure>
    ${section('Supported hardware', `<p>${compatibility}</p>`)}${link('/guides/live', 'Read the Live guide')}`,
  },
  studio: {
    category: 'On your screen', title: 'Oculyr Studio', description: 'Write, organize and save performance texts before sending them to Oculyr Live.',
    body: `<div class="button-row">${link(apps.studio, 'Open Studio', 'primary')}${link('/guides/studio', 'Learn how to use Studio')}</div>
    <div class="product-detail"><div>
    ${section('Write cue by cue', '<p>Create a Song or Speech and type or paste into the multiline editor. Each new line becomes a cue. Give the text a name and organize it in your library.</p>')}
    ${section('Set timing before you go', '<p>Save a default mode and settings for the text. Songs can use BPM and beats per cue. Speeches can use a fixed duration. Manual is available for both.</p>')}
    ${section('Send a saved snapshot', '<p>Enter the code shown by Live in the selected text’s Send to Live dialog. Studio saves that text before sharing the acknowledged version.</p>')}
    </div><figure>${studioImage()}<figcaption>${studioNote}</figcaption></figure></div>`,
  },
  install: {
    category: 'Setup', title: 'Install Oculyr Live', description: 'Check hardware compatibility and add Oculyr Live using Meta’s supported web app setup.',
    toc: true,
    body: `${section('Check compatibility', `<p>${compatibility}</p><p>Pair your glasses in the Meta AI mobile app and follow its software-update prompts. Use an internet connection for initial loading, Studio sign-in and content transfer.</p>`)}
    ${section('Add Live to the glasses', `<p>Use Meta’s manual web app installation path for developer testing. Public Explore listing status for Oculyr remains unverified.</p>${steps(['Enable Developer Mode in the Meta AI app using the current <a href="' + meta.setup + '">Meta Web Apps documentation</a>.', 'Open <strong>App Settings → App connections → Add a Web App</strong>.', 'Enter <code>' + apps.live + '</code>. Confirm the addition and open Live from the glasses’ web apps area.'])}<p>A Meta installation QR adds the app in Meta AI. It is different from the temporary code Live displays for sending a text.</p><figure class="install-qr">${img('install-qr.png', 'Meta AI setup QR for Oculyr Live', 410, 410)}<figcaption>Scan with your phone to open the Meta AI web app setup. Review the Oculyr Live name and URL before confirming.</figcaption></figure><div class="button-row">${link(metaInstallLink, 'Add Live in Meta AI', 'primary')}${openLive()}${link(meta.help, 'Meta setup FAQ')}</div>`)}
    ${section('Open Studio', `<p>Create or sign in to a verified Studio account to open the workspace.</p>${openStudio()}`)}
    ${section('Prepare a text', '<p>Choose New text, give it a name, choose Song or Speech and paste or type your words. Use one line per cue. Set the available playback mode and choose Save text.</p>')}
    ${section('Connect Studio and Live', '<p>Choose Start session in Live. Enter its nine-character code under Send to Live in the open Studio text, then submit. The session code identifies the receiving session. Studio sends one saved snapshot.</p><p><a href="/guides/sharing">See sharing and code troubleshooting</a>.</p>')}
    ${section('Start a performance', '<p>After Live loads the text, choose the mode and confirm timing if prompted. In Manual, use Right on the focused cue to advance. Select on the cue pauses playback and opens controls. Choose Resume to continue. End the session when finished.</p><p><a href="/getting-started">Walk through your first performance</a> or <a href="/support">troubleshoot installation</a>.</p>')}`,
  },
  'getting-started': {
    category: 'First performance', title: 'Getting started', description: 'Prepare a four-line practice text and take it from Studio to Live.',
    toc: true,
    body: `${appLinks()}
    ${section('Know the two apps', '<p>Studio is your writing and timing workspace. Live receives one text and runs it on your display.</p>')}
    ${section('Check and install your glasses', '<p>Pair Meta Ray-Ban Display in Meta AI and follow the <a href="/install">installation steps</a>. Open Live. You should see Start session.</p>')}
    ${section('Create your first text', `<p>Sign in to Studio, select <strong>New text</strong>, name it First Light and choose Speech. Paste these four lines into the editor.</p>${practice}<p>Studio should show four cues. Choose Save text to store it in your library.</p>`)}
    ${section('Choose timing', '<p>Choose Manual for the first run. For a paced run, choose Time and enter five seconds per cue. Save the text again. For a Song, choose BPM and set tempo and beats per cue.</p>')}
    ${section('Send and open your text', '<p>Select Start session in Live. In the Studio editor select Send to Live, enter the nine characters and submit. Live should show the received text and synchronization choices. Choose Manual.</p>')}
    ${section('Navigate your first performance', '<p>Put focus on the displayed cue. With Neural Band, pinch index finger and thumb to select. With the glasses touchpad, use a single-finger tap to select. Select opens performance controls. Use the rightward band swipe or forward touchpad swipe to advance the focused Manual cue.</p><p>Open the <a href="/guides/gestures">gesture reference</a> for previous and next controls.</p>')}
    ${section('Pause, restart or finish', '<p>To pause playback, select the focused cue. Choose Resume in performance controls to continue. After the last cue, choose Restart to return to the first cue. Home or End session clears the loaded text.</p>')}
    ${section('Troubleshoot', '<p>If the code expires, start a fresh session. If timing looks wrong, check the selected text type and mode, then review <a href="/guides/synchronization">timing</a> or <a href="/support">support</a>.</p>')}${appLinks()}`,
  },
  guides: { category: 'Resources', title: 'User guides', description: 'Learn Studio, Live, synchronization, wearable gestures and session sharing.', body: guideCards() },
  'guides/studio': {
    category: 'User guide', title: 'Using Studio', description: 'Create and save texts, organize the library, configure timing and send to Live.',
    toc: true,
    body: `${openStudio()}
    ${section('Create or recover an account', '<p>On the Studio sign-in screen choose Create account, enter your email and password, then follow the confirmation email. Return to Sign in. Use Forgot password? if you lose access. The library opens after authentication.</p>')}
    <figure class="product-figure">${img('studio-sign-in.webp', 'Studio sign-in page with email and password fields', 1080, 583)}<figcaption>Studio sign-in</figcaption></figure>
    ${section('Create, edit and rename a text', `<p>Select New text, edit the title and choose Song or Speech. Type or paste plain text into <strong>Lyrics or script</strong>. One newline makes a cue. Blank lines can create pauses. Open Line timing (optional) to set beats for a Song cue or seconds for a Speech cue. Leave the field blank to use the text defaults. Use Line character counts to find lines over 80 Unicode characters, including spaces, before sending.</p><figure class="narrow-figure">${studioImage()}<figcaption>${studioNote}</figcaption></figure>`)}
    ${section('Organize or remove texts', '<p>Use the library’s folder controls to create or rename a folder. Open a text and use Move to choose a destination or No folder, then save it. Use the star to mark a favourite. For removal, use the text’s delete action and confirm the selected title.</p>')}
    ${section('Set synchronization', '<p>In Oculyr Sync choose BPM or Manual for a Song, or Manual or Time for a Speech. Adjust BPM, beats per cue, optional count-in and start offset where shown. Tap to sync measures multiple taps. Confirm the measurement to use it, or reset and tap again. <a href="/guides/synchronization">See limits and examples</a>.</p>')}
    ${section('Save the selected text', '<p>Select Save text and wait for the saved status. If the save fails or there is a version conflict, preserve your writing before reloading. Resolve the conflict and retry the selected text.</p>')}
    ${section('Send to Live', '<p>Open the desired text, choose Send to Live, enter the current code and activate the dialog’s send action. Studio saves the selected version before delivery. Resolve a pending attachment before retrying. Live is where you preview actual wearable playback and choose display preferences.</p><p><a href="/guides/sharing">Read the sharing guide</a>.</p>')}
    ${section('Account and appearance', '<p>Use the Settings cog for account settings. Use the theme control to change the Studio appearance. Check your login before editing if the workspace reports an authentication or configuration problem.</p>')}${openStudio()}`,
  },
  'guides/live': {
    category: 'User guide', title: 'Using Live', description: 'Receive a complete text and control its playback on a wearable display.',
    toc: true,
    body: `${openLive()}
    ${section('Receive one text', `<p>Open Live and choose Start session. Leave the receiving screen open while you send from the matching Studio text. Live loads the complete copy before playback.</p><figure class="narrow-figure">${img('live-1.webp', 'Live start screen with Start session action', 600, 600)}<figcaption>${liveNote}</figcaption></figure>`)}
    ${section('Choose synchronization and timing', '<p>Select the available mode for the text type. Review the saved value on the timing dial. Move left or right to adjust. Open Options for Tap sync or Advanced, then select the circular checkmark to confirm and start playback. A configured count-in prepares you before the first cue.</p>')}
    ${section('Control playback', `<p>After Manual starts, focus the cue. Right advances and Left reviews the previous cue. Select on the focused cue pauses playback and opens Performance controls in every mode. Choose Resume to continue, Adjust BPM or Adjust time to revisit automatic timing, or Use Manual or an available automatic mode to switch.</p><figure class="narrow-figure">${liveImage()}<figcaption>${liveNote}</figcaption></figure>`)}
    ${section('Change the display', '<p>Open Settings for Layout, Text size, Alignment, Text colour and the visibility of Progress, Cue counter, Timing indicator and Playback status. Opening settings or help pauses playback. Return to the cue and explicitly resume when ready.</p>')}
    ${section('Restart, exit and recover', '<p>After playback finishes, choose Restart on the cue screen or in Performance controls to go back to the beginning. Home or End session clears the current text. Live can play a received text locally while that session remains open. If Live is reloaded or closed, start a new session and send again.</p>')}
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
    <a href="/#demo">Try the wearable demonstration</a>`,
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
    ${section('Adjust timing and operate controls', '<p>Use discrete Left/Right on the timing dial to adjust the value. The dial also handles continuous pointer drag when the host exposes it, via a band pinch-and-drag or a touchpad touch-and-drag. Use Select repeatedly in Tap sync to record taps, then select confirm or reset.</p><p>During performance, move focus to the performance controls and Select. Use the controls to resume, adjust timing or restart a finished performance. Choose Home or End session to clear the text.</p>')}
    ${section('Hardware verification', `<p>These app actions follow Meta’s documented input events. Physical gesture recognition, optional continuous drag and the touchpad-only journey still need testing on actual glasses. <a href="${meta.input}">Read Meta input and navigation documentation</a>.</p>`)}`,
  },
  'guides/sharing': {
    category: 'User guide', title: 'Send a text to Live', description: 'Use the temporary Live session code to send one saved snapshot from Studio.',
    toc: true,
    body: `${section('Start the receiving session', '<p>In Live choose Start session. Keep the receiving screen visible and give the displayed nine-character code to the intended Studio sender. The code routes delivery. Live holds a separate proof for reading the snapshot.</p>')}
    ${section('Send the selected text', steps(['Sign in to Studio and open the text you intend to send.', 'Select Send to Live and enter the current Live code.', 'Activate Send to Live in the dialog. Studio saves the selected text, then attaches the acknowledged version.', 'Wait for Live to accept the snapshot and show its synchronization choices. Check Studio’s status if delivery is uncertain.']))}
    ${section('Understand expiry and cancellation', '<p>The source implementation allows up to ten minutes for a Live session and one consumption. Studio can cancel a pending offer. A copy already received cannot be recalled. Editing the source later leaves the received snapshot as it was.</p><p>For an expired or already-used code, end the old Live session and start a new one. Resolve any pending Studio status before sending again.</p>')}
    ${section('Know what each code is for', '<p>An installation QR adds the Live web app in Meta AI. The Live session code transfers one text and creates no permanent pairing. Older Oculyr versions used content-sharing QR offers. Keep any older claim-authority QR private and send it only to its intended recipient.</p>')}${appLinks()}`,
  },
  support: {
    category: 'Resources', title: 'Support', description: 'Find help with installation, text delivery, timing, gestures and accounts.',
    body: `${section('Installation and launcher', details([
      ['Live won’t install or appear', 'Check that you have Meta Ray-Ban Display paired to Meta AI. Review the <a href="/install">manual installation path</a> and verify the exact Live URL in App connections.'],
      ['The icon looks different', 'Compare the launcher after reopening Live with Meta’s current web app setup requirements. Icon rendering depends on Meta’s runtime.'],
    ]))}
    ${section('Texts and timing', details([
      ['Live didn’t receive my text', 'Keep the Live receiving screen visible. Check the current nine-character code, the Studio save status and both connections. Review <a href="/guides/sharing">sharing</a>.'],
      ['A QR code doesn’t work', 'Check whether it is a Meta installation QR or an older content QR. For current Studio-to-Live delivery, start a Live session and use the code it displays.'],
      ['Cues advance too fast or slowly', 'Check the mode, BPM and beats per cue or seconds per cue. Use the <a href="/guides/synchronization">timing calculator</a>.'],
    ]))}
    ${section('Glasses controls', details([
      ['Neural Band or touchpad doesn’t respond', 'Check which control has focus and match the action to the <a href="/guides/gestures">gesture guide</a>. Try the documented alternate input method when available.'],
      ['A cue is hard to read', 'Open Live settings, choose a readable size and layout, or shorten long lines in Studio and send the text to a new session.'],
    ]))}
    ${section('Account and privacy', details([
      ['I can’t sign in', 'Use Studio’s password reset flow with the address used for registration. Check for the confirmation or reset email before retrying.'],
      ['I want to delete my account', 'Read the <a href="/data-deletion">data deletion draft</a> for available self-service actions and request status.'],
    ]))}
    <p>If the issue persists, see <a href="/contact">contact availability</a>. Keep device details, steps and visible error text handy, with private codes and script content removed.</p>`,
  },
  faq: { category: 'Resources', title: 'Frequently asked questions', description: 'Answers about installation, devices, accounts, pricing and playback.', body: details(faq) },
  contact: {
    category: 'Oculyr', title: 'Contact', description: 'Contact availability for Oculyr product, support, privacy and legal inquiries.',
    body: '<p>Public Oculyr contact channels are pending verification. For setup and product questions, visit the <a href="/support">support centre</a> or browse the <a href="/guides">user guides</a>.</p>',
  },
  changelog: {
    category: 'Resources', title: 'Changelog', description: 'Public release notes for Oculyr Studio and Oculyr Live.',
    body: '<p>The current source revision includes smaller Live startup bundles, updated launcher artwork and the Studio-to-Live session-code workflow. Deployed versions can differ. See the <a href="/guides">user guides</a> for the documented workflow.</p>',
  },
}
