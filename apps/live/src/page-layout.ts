import { useLayoutEffect, useRef, useState } from 'react'
import type { PageHandle } from '@wearables-ui-toolkit/mrbd'

export function usePageHeaderMeasurement() {
  const pageRef = useRef<PageHandle>(null)
  const [headerHeight, setHeaderHeight] = useState<number>()
  useLayoutEffect(() => {
    const measured = pageRef.current?.getHeaderHeight()
    if (measured !== headerHeight) setHeaderHeight(measured)
  }, [headerHeight])
  return { pageRef, headerHeight }
}
