type PlaybackRuntime = Pick<typeof import('@oculyr/sync'), 'PlaybackEngine' | 'createTimeline'>

let prepared: PlaybackRuntime | undefined
let preparation: Promise<void> | undefined

/** Public code only; completed together with screen preparation before ready. */
export function preparePlaybackRuntime(): Promise<void> {
  preparation ??= import('@oculyr/sync').then(runtime => { prepared = runtime })
  return preparation
}

export function playbackRuntime(): PlaybackRuntime {
  if (!prepared) throw new Error('Playback code is not ready.')
  return prepared
}
