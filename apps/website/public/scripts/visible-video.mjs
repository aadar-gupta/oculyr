export function playWhenVisible(video, header, signal) {
  const document = video.ownerDocument
  const window = document.defaultView
  let frame = 0
  let playing = false

  async function play() {
    try {
      await video.play()
    } catch (error) {
      // Some browsers require a user gesture for audible autoplay.
      if (signal.aborted || !playing || error.name !== 'NotAllowedError' || video.muted) return
      video.muted = true
      await video.play().catch(() => { /* Playback may be interrupted by scrolling away. */ })
    }
  }

  function syncPlayback() {
    const rect = video.getBoundingClientRect()
    const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0)
    const height = Math.min(window.innerHeight, rect.bottom) - Math.max(top, rect.top)
    const width = Math.min(window.innerWidth, rect.right) - Math.max(0, rect.left)
    const visible = !document.hidden && rect.width > 0 && rect.height > 0 &&
      height >= rect.height / 2 && width >= rect.width / 2
    if (playing === visible) return
    playing = visible
    if (visible) void play()
    else video.pause()
  }

  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(() => {
      frame = 0
      syncPlayback()
    })
  }

  window.addEventListener('scroll', schedule, { passive: true, signal })
  window.addEventListener('resize', schedule, { signal })
  document.addEventListener('visibilitychange', syncPlayback, { signal })
  const resize = new ResizeObserver(schedule)
  resize.observe(video)
  if (header) resize.observe(header)
  signal.addEventListener('abort', () => {
    resize.disconnect()
    window.cancelAnimationFrame(frame)
    video.pause()
  })
  syncPlayback()
  return () => { if (playing && video.paused) void play() }
}
