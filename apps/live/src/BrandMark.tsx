import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'
import { LIVE_WORDMARK } from './brand-assets'

export function BrandMark() {
  return (
    <div className="live-brand" role="banner" aria-label={BRAND.live}>
      <img className="live-wordmark" src={LIVE_WORDMARK.src}
        width={LIVE_WORDMARK.intrinsicWidth} height={LIVE_WORDMARK.intrinsicHeight} alt={BRAND.name} />
      <TextView textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Live</TextView>
    </div>
  )
}
