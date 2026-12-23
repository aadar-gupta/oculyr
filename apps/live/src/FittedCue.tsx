import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { cuePreview } from './cue-preview'

export const FittedCue = memo(function FittedCue({ text, maximum, primary = false }: {
  text: string; maximum: TextStyle; primary?: boolean
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLElement | null>(null)
  const visibleText = useMemo(() => primary ? text : cuePreview(text), [text, primary])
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
  const [fit, setFit] = useState({ text, maximum, fitRevision, level: 0, truncated: false, lines: 1 })
  const current = fit.text === text && fit.maximum === maximum && fit.fitRevision === fitRevision
    ? fit : { level: 0, truncated: false, lines: 1 }
  const { level, truncated, lines } = current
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
    if (!truncated && width > 0 && height > 0
      && (inner.scrollWidth > width || inner.scrollHeight > height || inner.getBoundingClientRect().height > height)) {
      const next = level + 1
      const truncated = next >= sizes.length
      const lineHeight = readout.current ? Number.parseFloat(getComputedStyle(readout.current).lineHeight) : NaN
      const lines = Number.isFinite(lineHeight) && lineHeight > 0 ? Math.max(1, Math.floor(height / lineHeight)) : 1
      setFit({ text, maximum, fitRevision, level: truncated ? level : next, truncated, lines })
    }
  }, [text, maximum, fitRevision, level, truncated, sizes])
  return <div ref={viewport} className="fitted-cue" data-truncated={truncated}>
    <div ref={content} className="fitted-cue-content">
      <TextView ref={readout} as={primary ? 'h1' : 'p'} textStyle={sizes[level]}
        style={truncated ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' } : undefined}>
        {primary ? <strong>{text}</strong> : visibleText !== text ? <>
          <span aria-hidden="true">{visibleText}</span><span className="cue-full-text">{text}</span>
        </> : text}
      </TextView>
    </div>
  </div>
})
