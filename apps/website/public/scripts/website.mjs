import { cueSeconds } from './playback.mjs'

function initVideo(button, signal) {
  button.addEventListener('click', () => {
    const shell = button.closest('[data-video-shell]')
    if (!shell) return
    const frame = document.createElement('iframe')
    frame.title = 'Oculyr Demo on YouTube'
    frame.src = button.dataset.videoUrl
    frame.allow = 'encrypted-media; picture-in-picture; fullscreen'
    frame.allowFullscreen = true
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    shell.replaceChildren(frame)
    frame.focus()
    // Stop the player when Astro leaves the page; don't retain playback off-screen.
    signal.addEventListener('abort', () => frame.remove(), { once: true })
  }, { signal, once: true })
}

function initCalculator(form, signal) {
  const output = form.querySelector('output')
  form.addEventListener('submit', (event) => event.preventDefault(), { signal })
  form.addEventListener('input', () => {
    const bpm = form.elements.namedItem('bpm').valueAsNumber
    const beats = form.elements.namedItem('beats').valueAsNumber
    const seconds = cueSeconds(bpm, beats)
    output.value = form.matches(':valid') && Number.isFinite(seconds)
      ? new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 }).format(seconds) + ' seconds per cue'
      : 'Enter BPM from 1 to 300 and positive beats.'
  }, { signal })
}

let active
let theme = 'dark'
try {
  theme = localStorage.getItem('oculyr-theme') === 'light' ? 'light' : 'dark'
} catch { /* Color theme can still be changed for this visit. */ }
document.documentElement.dataset.theme = theme

function start() {
  active?.abort()
  active = new AbortController()
  const { signal } = active
  document.documentElement.dataset.theme = theme
  const themeButton = document.querySelector('.theme')
  if (themeButton) {
    themeButton.setAttribute('aria-pressed', String(theme === 'light'))
    themeButton.addEventListener('click', () => {
      theme = theme === 'light' ? 'dark' : 'light'
      document.documentElement.dataset.theme = theme
      themeButton.setAttribute('aria-pressed', String(theme === 'light'))
      try { localStorage.setItem('oculyr-theme', theme) } catch { /* Browser storage is optional. */ }
    }, { signal })
  }
  for (const menu of document.querySelectorAll('.products-menu, .mobile-nav')) {
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menu.open) {
        menu.open = false
        menu.querySelector('summary').focus()
      }
    }, { signal })
    document.addEventListener('click', (event) => {
      if (!menu.contains(event.target)) menu.open = false
    }, { signal })
  }
  document.querySelectorAll('[data-calculator]').forEach((node) => initCalculator(node, signal))
  document.querySelectorAll('[data-load-video]').forEach((node) => initVideo(node, signal))
}

document.addEventListener('astro:page-load', start)
document.addEventListener('astro:before-swap', () => active?.abort())
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
else start()
