import { useCallback, useLayoutEffect, useState } from 'react'

export function useTimingViewport() {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [viewportHeight, setViewportHeight] = useState<number>()
  const viewportRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    setElement(node)
    return () => setElement(current => current === node ? null : current)
  }, [])
  useLayoutEffect(() => {
    if (!element) return
    const update = () => setViewportHeight(previous =>
      previous === element.clientHeight ? previous : element.clientHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return { viewportRef, viewportHeight }
}
