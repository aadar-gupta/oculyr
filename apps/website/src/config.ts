export const site = 'https://oculyr.app'
export const apps = {
  studio: 'https://studio.oculyr.app',
  live: 'https://live.oculyr.app',
} as const
export const meta = {
  help: 'https://developers.meta.com/wearables/faq/',
  setup: 'https://wearables.developer.meta.com/docs/develop/webapps/',
  input: 'https://wearables.developer.meta.com/docs/develop/webapps/build/input-and-navigation/',
  showcase: 'https://developers.meta.com/wearables/web-apps-submission/',
} as const
export const products = [
  { key: 'live', name: 'Oculyr Live', href: '/live', icon: 'glasses', description: 'Wearable teleprompter' },
  { key: 'studio', name: 'Oculyr Studio', href: '/studio', icon: 'panels-top-left', description: 'Performance workspace' },
] as const
export const guides = [
  ['Studio', '/guides/studio', 'Write, organize and save your texts.'],
  ['Live', '/guides/live', 'Receive a text and run a performance.'],
  ['Synchronization', '/guides/synchronization', 'Choose a mode and calculate cue duration.'],
  ['Gestures', '/guides/gestures', 'Navigate and control playback.'],
  ['Sharing', '/guides/sharing', 'Move a saved text into a Live session.'],
] as const

// Format from Meta's web-app publishing reference. Keep the QR in sync.
export const metaInstallLink = 'fb-viewapp://web_app_deep_link?' + new URLSearchParams({
  appName: 'Oculyr Live',
  appUrl: apps.live,
}).toString().replaceAll('+', '%20')
