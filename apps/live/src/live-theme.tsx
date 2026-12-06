import type { ComponentProps } from 'react'
import { Button, Page } from '@wearables-ui-toolkit/mrbd'
import { useLiveMaterial } from './live-material'

export function LiveButton(props: ComponentProps<typeof Button>) {
  const material = useLiveMaterial()
  return <Button {...props} material={material} />
}

export function LivePage(props: ComponentProps<typeof Page>) {
  const label = [props.headerText, props.headerMetadata].filter(Boolean).join(', ')
  return <Page {...props} aria-label={props['aria-label'] ?? label} showHeader={false} />
}
