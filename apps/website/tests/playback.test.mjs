import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createPlayback, cueSeconds } from '../public/scripts/playback.mjs'

test('BPM and fractional beats produce seconds per cue', () => {
  assert.equal(cueSeconds(120, 4), 2)
  assert.equal(cueSeconds(120, 1.5), 0.75)
})

test('delayed updates catch up and stop at the end', () => {
  let time = 0
  const playback = createPlayback(() => 4, () => 1000, () => time)
  playback.toggle()
  time = 2200
  playback.tick()
  assert.equal(playback.cue, 2)
  time = 4100
  playback.tick()
  assert.equal(playback.cue, 3)
  assert.equal(playback.state, 'finished')
  playback.toggle()
  assert.equal(playback.cue, 0)
})

test('pause and resume preserve time until the next cue', () => {
  let time = 0
  const playback = createPlayback(() => 4, () => 1000, () => time)
  playback.toggle()
  time = 700
  playback.toggle()
  time = 5000
  playback.toggle()
  time = 5299
  playback.tick()
  assert.equal(playback.cue, 0)
  time = 5300
  playback.tick()
  assert.equal(playback.cue, 1)
})

test('manual mode advances only when requested and resets cleanly', () => {
  const playback = createPlayback(() => 2, () => Infinity)
  playback.toggle()
  playback.tick()
  assert.equal(playback.cue, 0)
  playback.move(1)
  assert.equal(playback.cue, 1)
  playback.move(1)
  assert.equal(playback.state, 'finished')
  playback.move(-1)
  assert.equal(playback.cue, 0)
  playback.reset()
  assert.equal(playback.state, 'ready')
})
