import { Button, ButtonGroup, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'
import homeIcon from '@wearables-ui-toolkit/icons/svg/house__filled.svg'
import { useLocation, useNavigate } from 'react-router-dom'
import { LIVE_EYE, LIVE_WORDMARK } from './brand-assets'
import { useLive } from './context'

export function BrandMark() {
  const live = useLive()
  const navigate = useNavigate()
  const location = useLocation()
  const compact = location.pathname.endsWith('/perform')
  const artwork = compact ? LIVE_EYE : LIVE_WORDMARK
  return (
    <div className="live-brand" role="banner" aria-label={BRAND.live}>
      <img className={compact ? 'live-eye' : 'live-wordmark'} src={artwork.src}
        width={artwork.intrinsicWidth} height={artwork.intrinsicHeight} alt={BRAND.name} />
      {!compact && <TextView textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Live</TextView>}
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
