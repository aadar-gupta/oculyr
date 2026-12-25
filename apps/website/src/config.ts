export const site = 'https://oculyr.app'
export const contactEmail = 'oculyr.app@gmail.com'
export const demoVideo = {
  id: '4IFDHNcSiZo',
  url: 'https://www.youtube.com/watch?v=4IFDHNcSiZo',
  embed: 'https://www.youtube-nocookie.com/embed/4IFDHNcSiZo?autoplay=0&playsinline=1&rel=0',
} as const
export const liveListing = 'https://metaglassapps.com/app/oculyr-live'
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
  ['Live', '/guides/live', 'Browse saved writing and run a performance.'],
  ['Synchronization', '/guides/synchronization', 'Choose a mode and calculate cue duration.'],
  ['Gestures', '/guides/gestures', 'Navigate and control playback.'],
  ['Connect glasses', '/guides/sharing', 'Approve read-only access to your saved library.'],
] as const

// Format from Meta's web-app publishing reference. Keep the QR in sync.
export const metaInstallLink = 'fb-viewapp://web_app_deep_link?' + new URLSearchParams({
  appName: 'Oculyr Live',
  appUrl: apps.live,
}).toString().replaceAll('+', '%20')
