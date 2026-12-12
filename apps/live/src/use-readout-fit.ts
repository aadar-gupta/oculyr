import { useLayoutEffect, useRef, useState } from 'react'
import { TextStyle } from '@wearables-ui-toolkit/mrbd'

export const regularReadout: readonly TextStyle[] = [TextStyle.NUMERAL1, TextStyle.NUMERAL2, TextStyle.BODY2_EMPHASIZED]
export const mediumReadout: readonly TextStyle[] = [TextStyle.NUMERAL2, TextStyle.BODY2_EMPHASIZED]
export const compactReadout: readonly TextStyle[] = [TextStyle.BODY2_EMPHASIZED]

export function useReadoutFit(label: string, styles: readonly TextStyle[]) {
  const viewport = useRef<HTMLDivElement>(null)
  const readoutRef = useRef<HTMLElement | null>(null)
  const [fit, setFit] = useState({ label, styles, level: 0 })
  const level = fit.label === label && fit.styles === styles ? fit.level : 0
  useLayoutEffect(() => {
    const outer = viewport.current
    const text = readoutRef.current
    if (!outer || !text) return
    let width = outer.clientWidth
    if (width > 0 && Math.max(text.scrollWidth, text.getBoundingClientRect().width) > width && level + 1 < styles.length) {
      setFit({ label, styles, level: level + 1 })
    }
    const observer = new ResizeObserver(() => {
      if (width === outer.clientWidth) return
      width = outer.clientWidth
      setFit({ label, styles, level: 0 })
    })
    observer.observe(outer)
    return () => observer.disconnect()
  }, [label, level, styles])
  return { viewport, readoutRef, style: styles[level] }
}
