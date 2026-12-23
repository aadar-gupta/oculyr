import sunIcon from './assets/visibility-sun.svg'
import moonIcon from './assets/visibility-moon.svg'
import settingsIcon from './assets/settings-cog.svg'
import { ButtonGroup, ButtonRail, InteractableBase, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { BRAND } from '@oculyr/shared-types'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { LIVE_EYE, LIVE_WORDMARK } from './brand-assets'
import { useLive } from './context'
import { LiveButton } from './live-theme'
import { boundedNavigation } from './live-navigation'
import helpIcon from '@wearables-ui-toolkit/icons/svg/circlequestion__filled.svg'
import menuIcon from './assets/performance-menu.svg'
import { useScreenHelp } from './screen-help'
import type { Surroundings } from './live-palette'

function HeaderActions({ library, children }: { library: boolean; children: ReactNode }) {
  return library ? <ButtonRail centerContentWhenSmallerThanWidth={false}>{children}</ButtonRail>
    : <ButtonGroup alignment="end">{children}</ButtonGroup>
}

export function BrandMark({ surroundings, toggleVisibility }: { surroundings: Surroundings; toggleVisibility: () => void }) {
  const live = useLive()
  const location = useLocation()
  const compact = /\/(perform|controls)$/.test(location.pathname)
  const libraryHeader = location.pathname === '/' || location.pathname.startsWith('/folders/')
  const { trigger: helpTrigger, open: helpOpen, toggle: toggleHelp, overlay: helpOverlay } = useScreenHelp()
  const home = useRef<HTMLAnchorElement>(null)
  const settings = useRef<ButtonHandle>(null)
  const registerHeaderTargets = live.registerHeaderTargets
  useLayoutEffect(() => registerHeaderTargets({
    home: home.current,
    settings: settings.current?.getElement() ?? null,
  }), [registerHeaderTargets, compact, libraryHeader])
  const navigate = useNavigate()
  const artwork = compact ? LIVE_EYE : LIVE_WORDMARK
  const context = location.pathname === '/' ? ''
    : location.pathname === '/settings' ? 'DISPLAY · SESSION ONLY'
      : location.pathname.endsWith('/controls') ? 'PERFORMANCE CONTROLS'
        : location.pathname.endsWith('/perform') ? ''
          : /^\/scripts\/[^/]+$/.test(location.pathname) ? ''
          : location.pathname.endsWith('/timing') ? ''
            : location.pathname.endsWith('/bpm') ? 'BPM SETUP' : 'SYNCHRONIZATION'
  return (
    <div className={libraryHeader ? 'live-brand live-brand-library' : 'live-brand'} role="banner" aria-label={BRAND.live}>
      <div className={compact ? 'live-identity-compact' : 'live-identity'}>
        <InteractableBase ref={home} as={Link} to="/" aria-label="Oculyr Live Home" className="live-brand-link"
          aria-description={live.receive.script ? 'End performance and return to your library' : 'Open Live home'}
          replace
          initialFocusEligible={false} onActivate={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault(); live.goHome()
          }} onClick={event => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) event.preventDefault()
          }}>
          <div className={compact ? 'live-identity-content' : 'live-identity-content live-identity-inline'}>
          <img className={compact ? 'live-eye' : 'live-wordmark'} src={artwork.src}
            width={artwork.intrinsicWidth} height={artwork.intrinsicHeight} alt={BRAND.name} />
          {!compact && <TextView textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Live</TextView>}
          </div>
        </InteractableBase>
      </div>
      {context && <TextView as="h1" className="live-context" textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>{context}</TextView>}
      {location.pathname === '/' && <TextView as="h1" className="live-screen-title" textStyle={TextStyle.META1}>Saved library</TextView>}
      <div className="live-brand-actions">
        <HeaderActions library={libraryHeader}>
          <LiveButton icon={surroundings === 'dark' ? moonIcon : sunIcon} aria-label="Dark surroundings"
            aria-description={surroundings === 'dark'
              ? 'Dark surroundings selected. Activate for brighter text in light surroundings.'
              : 'Light surroundings selected. Activate for softer text in dark surroundings.'}
            aria-pressed={surroundings === 'dark'} initialFocusEligible={false} onActivate={toggleVisibility} />
          <LiveButton ref={helpTrigger} icon={helpIcon} aria-label="Help" aria-haspopup="dialog"
            aria-expanded={helpOpen} initialFocusEligible={false} onActivate={toggleHelp} />
          <LiveButton ref={settings} aria-label="Settings" icon={settingsIcon} initialFocusEligible={false}
            disabled={location.pathname === '/settings'} onActivate={() => {
              live.session?.engine.pause()
              live.interruptReceive()
              navigate('/settings', boundedNavigation())
            }} />
          {compact && <LiveButton aria-label="Performance menu" icon={menuIcon}
            aria-expanded={location.pathname.endsWith('/controls')} initialFocusEligible={false}
            onActivate={() => {
              live.session?.engine.pause()
              if (location.pathname.endsWith('/controls')) {
                if (location.state?.controlsPushed) navigate(-1)
                else navigate(location.pathname.replace(/\/controls$/, '/perform'), { replace: true })
              } else {
                const options = boundedNavigation()
                navigate(location.pathname.replace(/\/perform$/, '/controls'), { ...options, state: { controlsPushed: !options.replace } })
              }
            }} />}
        </HeaderActions>
      </div>
      {helpOverlay}
    </div>
  )
}
