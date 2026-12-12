import eye from './assets/oculyr-eye.webp?inline'
import wordmark from './assets/oculyr-wordmark.webp?inline'

// Source-image metadata reserves the correct aspect ratio; CSS determines rendered size.
export const LIVE_WORDMARK = Object.freeze({
  src: wordmark,
  intrinsicWidth: 256,
  intrinsicHeight: 50,
})

export const LIVE_EYE = Object.freeze({
  src: eye,
  intrinsicWidth: 96,
  intrinsicHeight: 52,
})
