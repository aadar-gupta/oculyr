export function cueSeconds(bpm, beats) {
  return 60 / bpm * beats
}

export function createPlayback(count, duration, clock = () => performance.now()) {
  let cue = 0
  let state = 'ready'
  let deadline = 0
  let remaining = 0

  function tick() {
    const interval = duration()
    const now = clock()
    if (state !== 'playing' || !Number.isFinite(interval) || interval <= 0 || now < deadline) return
    const advanced = 1 + Math.floor((now - deadline) / interval)
    deadline += advanced * interval
    if (cue + advanced >= count()) {
      cue = count() - 1
      state = 'finished'
      return
    }
    cue += advanced
  }

  return {
    tick,
    get cue() { return cue },
    get state() { return state },
    toggle() {
      tick()
      if (state === 'playing') {
        remaining = Math.max(0, deadline - clock())
        state = 'paused'
      } else {
        if (state === 'finished') cue = 0
        deadline = clock() + (state === 'paused' ? remaining : duration())
        state = 'playing'
      }
    },
    move(offset) {
      if (cue + offset >= count()) {
        state = 'finished'
        return
      }
      cue = Math.max(0, cue + offset)
      if (state === 'finished') state = 'ready'
      remaining = duration()
      deadline = clock() + remaining
    },
    reset() {
      cue = 0
      state = 'ready'
      remaining = 0
      deadline = 0
    },
  }
}
