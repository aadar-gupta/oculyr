import { Button, ButtonGroup, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'
import homeIcon from '@wearables-ui-toolkit/icons/svg/house__filled.svg'
import { useLocation, useNavigate } from 'react-router-dom'
import { LIVE_WORDMARK } from './brand-assets'
import { useLive } from './context'

export function BrandMark() {
  const live = useLive()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="live-brand" role="banner" aria-label={BRAND.live}>
      <img className="live-wordmark" src={LIVE_WORDMARK.src}
        width={LIVE_WORDMARK.intrinsicWidth} height={LIVE_WORDMARK.intrinsicHeight} alt={BRAND.name} />
      <TextView textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Live</TextView>
      <div className="live-brand-actions">
        <ButtonGroup>
          <Button title="Home" icon={homeIcon} initialFocusEligible={false} onClick={() => {
            live.reset()
            navigate('/', { replace: true })
          }} />
          <Button title="Settings" icon="/settings-cog.svg" initialFocusEligible={false}
            disabled={location.pathname === '/settings'} onClick={() => {
              live.session?.engine.pause()
              navigate('/settings')
            }} />
        </ButtonGroup>
      </div>
    </div>
  )
}
