import { IconImage, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import previous from '@wearables-ui-toolkit/icons/svg/chevronleft__outline.svg'
import { LiveButton } from './live-theme'

export function ScreenHeading({ title, back, accent = false }: {
  title: string; back?: () => void; accent?: boolean
}) {
  return <div className="screen-heading">
    {back && <LiveButton icon={previous} initialFocusEligible={false} aria-label="Go back" onActivate={back} />}
    <TextView as="h1" className="screen-heading-title" textStyle={TextStyle.BODY2_EMPHASIZED}
      textColor={accent ? TextColor.ACCENT : TextColor.PRIMARY}>{title}</TextView>
  </div>
}

export function FeatureIcon({ source }: { source: string }) {
  return <span aria-hidden="true" className="feature-icon"><IconImage source={source} /></span>
}
