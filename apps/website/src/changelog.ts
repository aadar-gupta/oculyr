export interface ProductChange {
  date: string
  title: string
  summary: string
  commits: readonly string[]
}

// Curated from main's product commits, not generated release/deployment claims.
export const changes: Record<'studio' | 'live', readonly ProductChange[]> = {
  studio: [
    {
      date: '2026-12-24', title: 'Folder dragging and text moves',
      summary: 'Drag folders onto a folder or breadcrumb on desktop, or use Move with a keyboard or touchscreen. Moving a folder leaves drafts untouched. Moving a text saves its edits and settings when you confirm.',
      commits: ['8679b08'],
    },
    {
      date: '2026-12-22', title: 'A clearer library and destination browser',
      summary: 'Open folders and texts from their cards, edit titles independently, and browse nested destinations before confirming a move. Text cards show descriptions rather than writing excerpts. Title borders appear on hover while keyboard focus stays visible.',
      commits: ['6eb141d', '9d56664'],
    },
    {
      date: '2026-12-22', title: 'Nested folders for your writing',
      summary: 'Organize texts in nested folders, follow ancestry breadcrumbs, and create items in the current location. Folder operations synchronize independently of text drafts. A folder must have no subfolders before it can be deleted.',
      commits: ['000d53a'],
    },
    {
      date: '2026-12-21', title: 'Simpler glasses connection controls',
      summary: 'Review account access in a focused Connect glasses popup, with device management separate from writing and account preferences. Connecting glasses does not save drafts.',
      commits: ['8027044'],
    },
    {
      date: '2026-12-19', title: 'Manage account-connected glasses',
      summary: 'Explicitly approve read-only access to the account’s saved library, then manage connected glasses in Settings. The normal workflow replaces one-text sending with saved-library access; approval does not include unsaved drafts.',
      commits: ['cea2f5f'],
    },
  ],
  live: [
    {
      date: '2026-12-24', title: 'Keep Select in the default input mode',
      summary: 'Live no longer opts the whole page into optional wearable continuous drag. Select and directional input remain in the default mode, with browser pointer dragging local to the timing dial. Cold reopen after updating; physical-glasses confirmation of the reported gesture issue remains pending.',
      commits: ['e6cfdc1'],
    },
    {
      date: '2026-12-23', title: 'Nested browsing, compact Tools and longer cues',
      summary: 'Browse immediate folders and texts with a named Parent folder destination and independent pagination. Tools groups Settings, Help and surroundings. Saved-library playback loads complete longer cues, fits the current line, and shortens only adjacent visual previews.',
      commits: ['930e8f1'],
    },
    {
      date: '2026-12-22', title: 'Surroundings, loading feedback and library icons',
      summary: 'Choose light or dark surroundings, see feedback during loading, and distinguish Song, Speech and folder rows by their icons. Surroundings changes app contrast, not the glasses’ hardware brightness.',
      commits: ['829c986', 'd390a0f', '8649bba'],
    },
    {
      date: '2026-12-22', title: 'Single activation and BPM beat feedback',
      summary: 'Selected controls use one activation path. Four compact beat dots follow the performance clock, and BPM count-in is shown in beats rather than seconds. BPM remains a local clock, not automatic music detection.',
      commits: ['77c3b4c'],
    },
    {
      date: '2026-12-18', title: 'Remember a read-only account connection',
      summary: 'Connect through explicit Studio approval, browse the saved library, and load one complete text for local playback. Live can remember its revocable connection; private writing and playback remain in memory and are lost on reload.',
      commits: ['745f9eb'],
    },
  ],
}

export function changeList(product: keyof typeof changes) {
  return `<ol class="change-list">${changes[product].map((change, index) => `<li><details${index === 0 ? ' open' : ''}>
    <summary>
    <time datetime="${change.date}">${new Date(change.date + 'T12:00:00Z').toLocaleDateString('en', { dateStyle: 'long', timeZone: 'UTC' })}</time>
    <span>${change.title}</span></summary><p>${change.summary}</p>
    <p class="micro">Source ${change.commits.length === 1 ? 'commit' : 'commits'}: ${change.commits.map(hash =>
      `<a href="https://github.com/aadar-gupta/oculyr/commit/${hash}" aria-label="View source commit ${hash}"><code>${hash}</code></a>`).join(', ')}</p>
  </details></li>`).join('')}</ol>`
}

export function latestChanges() {
  return `<div class="updates-grid">${(['studio', 'live'] as const).map(product => {
    const change = changes[product][0]!
    const name = product === 'studio' ? 'Studio' : 'Live'
    return `<article class="update-card"><p class="eyebrow">Oculyr ${name} · <time datetime="${change.date}">${change.date}</time></p>
      <h3>${change.title}</h3><p>${change.summary}</p><a class="text-link" href="/changelog#${product}">All ${name} updates →</a></article>`
  }).join('')}</div>`
}
