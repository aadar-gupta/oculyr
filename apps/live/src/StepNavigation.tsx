import { ButtonGroup, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import previousIcon from '@wearables-ui-toolkit/icons/svg/circlearrowleft__filled.svg'
import nextIcon from '@wearables-ui-toolkit/icons/svg/circlearrowright__filled.svg'
import { LiveButton } from './live-theme'

export function StepNavigation({ index, count, label, change, children }: {
  index: number; count: number; label: string; change: (index: number) => void; children?: ReactNode
}) {
  const previous = useRef<ButtonHandle>(null)
  const next = useRef<ButtonHandle>(null)
  const moved = useRef<-1 | 1 | null>(null)
  useLayoutEffect(() => {
    if (moved.current === -1 && index === 0) next.current?.getElement()?.focus({ preventScroll: true })
    if (moved.current === 1 && index === count - 1) previous.current?.getElement()?.focus({ preventScroll: true })
    moved.current = null
  }, [index, count])
  if (count < 2) return children ? <ButtonGroup>{children}</ButtonGroup> : null
  return <div className="step-navigation">
    <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}
      aria-label={`${label}, page ${index + 1} of ${count}`}>{index + 1} / {count}</TextView>
    <ButtonGroup>
      <LiveButton ref={previous} icon={previousIcon} aria-label={`Previous ${label.toLowerCase()} page`}
        disabled={index === 0} onActivate={() => { moved.current = -1; change(index - 1) }} />
      <LiveButton ref={next} icon={nextIcon} aria-label={`Next ${label.toLowerCase()} page`}
        disabled={index === count - 1} onActivate={() => { moved.current = 1; change(index + 1) }} />
      {children}
    </ButtonGroup>
  </div>
}
