import { createPlayback, cueSeconds } from './playback.mjs'

const samples = {
  song: ['Take a breath.', 'Find your rhythm.', 'Let the moment carry you.', 'Stay in sync.'],
  speech: ['Welcome, everyone.', 'Let’s start with a question.', 'What can we make together?', 'Thank you for being here.'],
}

function initDemo(root, signal) {
  const get = (key) => root.querySelector('[data-' + key + ']')
  const field = (key) => get(key).value
  const mode = () => field('mode')
  const cues = () => samples[field('sample')]
  const duration = () => mode() === 'manual' ? Infinity : 1000 * (
    mode() === 'time' ? get('seconds').valueAsNumber : cueSeconds(get('bpm').valueAsNumber, get('beats').valueAsNumber)
  )
  const playback = createPlayback(() => cues().length, duration)
  const viewport = get('viewport')
  const resize = () => viewport.style.setProperty('--canvas-scale', String(viewport.clientWidth / 600))
  const observer = new ResizeObserver(resize)
  observer.observe(viewport)
  resize()
  let lastCue = -1
  let lastState = ''
  let lastSample = ''

  function render() {
    const { cue, state } = playback
    const text = cues()
    const layout = field('layout')
    get('mode-label').textContent = { manual: 'Manual', bpm: 'BPM', time: 'Time' }[mode()]
    get('previous').textContent = layout === 'context' ? text[cue - 1] ?? '' : ''
    get('cue').textContent = text[cue]
    get('next').textContent = layout === 'single' ? '' : text[cue + 1] ?? ''
    get('status').textContent = { ready: 'Ready', playing: 'Playing', paused: 'Paused', finished: 'Finished' }[state]
    get('count').textContent = (cue + 1) + ' / ' + text.length
    root.querySelector('progress').value = cue + 1
    get('play').textContent = { ready: 'Start playback', playing: 'Pause', paused: 'Resume', finished: 'Restart' }[state]
    get('back').disabled = cue === 0
    get('forward').disabled = cue === text.length - 1
    if (cue !== lastCue || state !== lastState || field('sample') !== lastSample) {
      get('announcement').textContent = get('status').textContent + '. Cue ' + get('count').textContent + '. ' + text[cue]
      lastCue = cue
      lastState = state
      lastSample = field('sample')
    }
  }

  function toggle() {
    for (const key of mode() === 'bpm' ? ['bpm', 'beats'] : mode() === 'time' ? ['seconds'] : []) {
      if (!get(key).reportValidity() || !get(key).value) {
        get(key).focus()
        return
      }
    }
    playback.toggle()
    get('controls').hidden = true
  }

  function change() {
    get('bpm-fields').hidden = mode() !== 'bpm'
    get('time-field').hidden = mode() !== 'time'
    playback.reset()
    get('controls').hidden = true
    render()
  }

  for (const key of ['bpm', 'beats', 'seconds']) get(key).required = true
  for (const key of ['sample', 'mode', 'bpm', 'beats', 'seconds']) get(key).addEventListener('input', change, { signal })
  get('layout').addEventListener('change', render, { signal })
  const controls = {
    play: toggle,
    reset: () => {
      playback.reset()
      get('controls').hidden = true
    },
    back: () => playback.move(-1),
    forward: () => playback.move(1),
    select: () => {
      if (playback.state === 'playing') playback.toggle()
      get('controls').hidden = false
    },
  }
  for (const [key, action] of Object.entries(controls)) {
    get(key).addEventListener('click', () => { action(); render() }, { signal })
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playback.state === 'playing') {
      playback.toggle()
      render()
    }
  }, { signal })
  const timer = setInterval(() => {
    if (playback.state !== 'playing' || mode() === 'manual') return
    const previousCue = playback.cue
    playback.tick()
    if (playback.cue !== previousCue || playback.state !== 'playing') render()
  }, 75)
  signal.addEventListener('abort', () => { observer.disconnect(); clearInterval(timer) }, { once: true })
  change()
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
  document.querySelectorAll('[data-demo]').forEach((node) => initDemo(node, signal))
  document.querySelectorAll('[data-calculator]').forEach((node) => initCalculator(node, signal))
}

document.addEventListener('astro:page-load', start)
document.addEventListener('astro:before-swap', () => active?.abort())
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true })
else start()
