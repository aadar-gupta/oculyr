import { playWhenVisible } from './visible-video.mjs'
import { cueSeconds } from './playback.mjs'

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

function initDemo(container, signal) {
  const video = container.querySelector('video')
  const sound = container.querySelector('.demo-sound')
  const header = document.querySelector('.top')
  const retryPlayback = playWhenVisible(video, header, signal)

  function updateSound() {
    sound.classList.toggle('has-sound', !video.muted)
    sound.setAttribute('aria-label', video.muted ? 'Unmute demo' : 'Mute demo')
  }

  updateSound()
  sound.hidden = false
  sound.addEventListener('click', () => {
    video.muted = !video.muted
    retryPlayback()
  }, { signal })
  video.addEventListener('volumechange', updateSound, { signal })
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
  const demo = document.querySelector('#watch-demo')
  if (demo) initDemo(demo, signal)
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
}

document.addEventListener('astro:page-load', start)
document.addEventListener('astro:before-swap', () => active?.abort())
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
else start()
