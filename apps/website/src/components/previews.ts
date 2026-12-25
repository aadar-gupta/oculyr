import { img } from './fragments.ts'

const screens = {
  library: [1726, 1116, 'Studio library with a Songs folder and two demo texts'],
  'song-edit': [1728, 1112, 'Song editor with BPM timing and four beats per cue'],
  'speech-edit': [1736, 1110, 'Speech editor with three cues and four seconds per cue'],
  'sign-in': [1736, 1112, 'Studio sign-in form with email and password fields'],
  move: [1728, 1114, 'Move folder dialog showing the current location and destination'],
  connect: [1728, 1108, 'Studio waiting for glasses to finish connecting after approval'],
  settings: [1728, 1108, 'Connected glasses settings with rename and revoke controls'],
} as const

export function studioPreview(screen: keyof typeof screens) {
  const [width, height, description] = screens[screen]
  const file = `studio/${screen}.png`
  return `<a class="studio-screen" href="/images/${file}" aria-label="View full size: ${description}">${img(file, description, width, height)}</a>`
}
