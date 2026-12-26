import type { ComponentProps } from 'react'
import { Button, Page } from '@wearables-ui-toolkit/mrbd'
import { useLiveMaterial } from './live-material'

export function LiveButton(props: ComponentProps<typeof Button>) {
  const iconOnly = Boolean(props.icon && !props.title)
  const material = useLiveMaterial(iconOnly)
  const iconClass = props.disabled ? 'icon-action' : 'icon-action interactive-icon'
  const glyph = iconOnly && typeof props.icon === 'string'
    ? { '--action-source': `url("${props.icon}")` } : undefined
  return <Button className={iconOnly ? iconClass : 'glass-action'} {...props} material={material}
    style={{ ...props.style, ...glyph }} data-glyph={glyph ? 'true' : undefined} />
}

export function LivePage(props: ComponentProps<typeof Page>) {
  const label = [props.headerText, props.headerMetadata].filter(Boolean).join(', ')
  return <Page {...props} aria-label={props['aria-label'] ?? label} showHeader={false} />
}
