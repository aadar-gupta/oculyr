import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'

export const FittedCue = memo(function FittedCue({ text, maximum, primary = false, overflow }: {
  text: string; maximum: TextStyle; primary?: boolean; overflow?: () => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const sizes = useMemo(() => {
    if (!primary) return maximum === TextStyle.META1 ? [TextStyle.META1] : [TextStyle.BODY2, TextStyle.META1]
    const all: TextStyle[] = [
      TextStyle.HEADING1, TextStyle.HEADING2, TextStyle.BODY1_EMPHASIZED,
      TextStyle.BODY2_EMPHASIZED, TextStyle.LABEL_EMPHASIZED,
    ]
    return all.slice(Math.max(0, all.indexOf(maximum)))
  }, [maximum, primary])
  const dimensions = useRef({ width: 0, height: 0 })
  const [fitRevision, setFitRevision] = useState(0)
  const [fit, setFit] = useState({ text, maximum, fitRevision, level: 0, failed: false })
  const current = fit.text === text && fit.maximum === maximum && fit.fitRevision === fitRevision
    ? fit : { level: 0, failed: false }
  const { level, failed } = current
  useLayoutEffect(() => {
    const outer = viewport.current
    if (!outer) return
    const refit = () => setFitRevision(revision => revision + 1)
    const observer = new ResizeObserver(() => {
      if (outer.clientWidth !== dimensions.current.width || outer.clientHeight !== dimensions.current.height) refit()
    })
    observer.observe(outer)
    document.fonts.addEventListener('loadingdone', refit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', refit)
    }
  }, [])
  useLayoutEffect(() => {
    const outer = viewport.current
    const inner = content.current
    if (!outer || !inner) return
    const width = outer.clientWidth
    const height = outer.clientHeight
    dimensions.current = { width, height }
    if (!failed && width > 0 && height > 0
      && (inner.scrollWidth > width || inner.getBoundingClientRect().height > height)) {
      const next = level + 1
      const failed = next >= sizes.length
      setFit({ text, maximum, fitRevision, level: failed ? level : next, failed })
      if (failed) overflow?.()
    }
  }, [text, maximum, fitRevision, level, failed, sizes, overflow])
  return <div ref={viewport} className="fitted-cue" data-fit-failed={failed}>
    <div ref={content} className="fitted-cue-content">
      <TextView as={primary ? 'h1' : 'p'} textStyle={failed ? TextStyle.META1 : sizes[level]}
        textColor={failed ? TextColor.SECONDARY : undefined} role={failed ? 'alert' : undefined}>
        {failed ? primary ? 'Use Single cue layout.' : 'Cannot fit.' : primary ? <strong>{text}</strong> : text}
      </TextView>
    </div>
  </div>
})
