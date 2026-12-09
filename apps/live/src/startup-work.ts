/** Optional work must not compete with the first rendered, interactive frame. */
export function afterInitialPaint(work: () => void): () => void {
  let frame: number | undefined
  let idle: number | undefined
  let timer: number | undefined
  let stopped = false
  function cancelScheduled() {
    if (frame !== undefined) window.cancelAnimationFrame(frame)
    if (idle !== undefined) window.cancelIdleCallback?.(idle)
    if (timer !== undefined) window.clearTimeout(timer)
    frame = idle = timer = undefined
  }
  function stop() {
    stopped = true
    cancelScheduled()
    document.removeEventListener('visibilitychange', schedule)
    window.removeEventListener('pagehide', stop)
  }
  function run() {
    if (stopped || document.hidden) return
    stop()
    work()
  }
  function schedule() {
    cancelScheduled()
    if (stopped || document.hidden) return
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        frame = undefined
        if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run)
        else timer = window.setTimeout(run, 0)
      })
    })
  }
  document.addEventListener('visibilitychange', schedule)
  window.addEventListener('pagehide', stop, { once: true })
  schedule()
  return stop
}
