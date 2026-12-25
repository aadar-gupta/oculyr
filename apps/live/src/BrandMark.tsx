import sunIcon from './assets/visibility-sun.svg'
import moonIcon from './assets/visibility-moon.svg'
import settingsIcon from './assets/settings-cog.svg'
import {
  ButtonGroup, ButtonRail, getVerticalMenuAnchorProps, InteractableBase, TextColor, TextStyle, TextView,
  TooltipMode, VerticalMenu, VerticalMenuButton, VerticalMenuCorner,
} from '@wearables-ui-toolkit/mrbd'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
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
import toolsIcon from '@wearables-ui-toolkit/icons/svg/circleellipsis__filled.svg'

function ToolsMenu({ afterExit, ...props }: ComponentProps<typeof VerticalMenu> & { afterExit(): void }) {
  const exited = useRef(afterExit)
  useLayoutEffect(() => { exited.current = afterExit }, [afterExit])
  useEffect(() => () => exited.current(), [])
  return <nav aria-label="Live tools commands"><VerticalMenu {...props} /></nav>
}

function HeaderActions({ library, children }: { library: boolean; children: ReactNode }) {
  return library ? <ButtonRail centerContentWhenSmallerThanWidth={false}>{children}</ButtonRail>
    : <ButtonGroup alignment="end">{children}</ButtonGroup>
}

export function BrandMark({ surroundings, toggleVisibility }: { surroundings: Surroundings; toggleVisibility: () => void }) {
  const live = useLive()
  const location = useLocation()
  const compact = /\/(perform|controls)$/.test(location.pathname)
  const libraryHeader = location.pathname === '/' || location.pathname.startsWith('/folders/')
  const tools = useRef<ButtonHandle>(null)
  const { open: helpOpen, toggle: toggleHelp, overlay: helpOverlay } = useScreenHelp(tools)
  const [toolsFor, setToolsFor] = useState<string | null>(null)
  const toolsOpen = toolsFor === location.key
  const restoreTools = useRef(false)
  const command = useRef<(() => void) | null>(null)
  const exitCommand = useRef<(() => void) | null>(null)
  const finishExit = useCallback(() => {
    const action = exitCommand.current
    exitCommand.current = null
    action?.()
  }, [])
  useEffect(() => () => { command.current = null; exitCommand.current = null }, [])
  const home = useRef<HTMLAnchorElement>(null)
  const registerHeaderTargets = live.registerHeaderTargets
  useLayoutEffect(() => registerHeaderTargets({
    home: home.current,
    settings: tools.current?.getElement() ?? null,
  }), [registerHeaderTargets, compact, libraryHeader])
  useLayoutEffect(() => {
    if (toolsOpen || !restoreTools.current) return
    restoreTools.current = false
    tools.current?.getElement()?.focus({ preventScroll: true })
    const action = command.current
    command.current = null
    action?.()
  }, [toolsOpen])
  function choose(event: { stopPropagation(): void }, action: () => void, navigateAfterDismissal = false) {
    event.stopPropagation()
    if (navigateAfterDismissal) exitCommand.current = action
    else command.current = action
    restoreTools.current = true; setToolsFor(null)
  }
  const navigate = useNavigate()
  const artwork = compact ? LIVE_EYE : LIVE_WORDMARK
  const folder = location.pathname.startsWith('/folders/')
    ? live.library?.folderId === location.pathname.split('/')[2] ? live.library.currentFolder?.name : null : null
  const context = location.pathname === '/' ? ''
    : location.pathname.startsWith('/folders/') ? folder ?? 'Library'
    : location.pathname === '/privacy' || location.pathname === '/terms' ? 'LEGAL'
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
      {context && <TextView as="h1" className="live-context" textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}
        style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{context}</TextView>}
      {location.pathname === '/' && <TextView as="h1" className="live-screen-title" textStyle={TextStyle.META1}>Saved library</TextView>}
      <div className="live-brand-actions">
        <HeaderActions library={libraryHeader}>
          <LiveButton ref={tools} icon={toolsIcon} aria-label="Tools" aria-haspopup="menu"
            aria-expanded={toolsOpen || helpOpen} initialFocusEligible={false}
            {...getVerticalMenuAnchorProps(VerticalMenuCorner.BELOW_RIGHT)}
            tooltipMode={toolsOpen ? TooltipMode.ALWAYS : TooltipMode.NONE}
            tooltipContent={<ToolsMenu aria-label="Live tools" autoFocusFirstItem afterExit={finishExit}
              onClick={event => event.stopPropagation()}
              onDismissRequest={() => {
                restoreTools.current = true; setToolsFor(null)
                tools.current?.getElement()?.focus({ preventScroll: true })
              }}>
              <VerticalMenuButton text="Settings" icon={settingsIcon} disabled={location.pathname === '/settings'}
                onActivate={event => choose(event, () => {
                  live.session?.engine.pause(); live.interruptReceive()
                  navigate('/settings', boundedNavigation())
                }, true)} />
              <VerticalMenuButton text="Help" icon={helpIcon} onActivate={event => choose(event, toggleHelp)} />
              <VerticalMenuButton text={surroundings === 'dark' ? 'Use light' : 'Use dark'}
                aria-label={surroundings === 'dark' ? 'Use light surroundings' : 'Use dark surroundings'}
                icon={surroundings === 'dark' ? moonIcon : sunIcon}
                aria-description={surroundings === 'dark'
                  ? 'Dark surroundings selected. Activate for brighter text in light surroundings.'
                  : 'Light surroundings selected. Activate for softer text in dark surroundings.'}
                onActivate={event => choose(event, toggleVisibility)} />
            </ToolsMenu>}
            onActivate={() => {
              if (toolsOpen) { restoreTools.current = true; setToolsFor(null) }
              else { command.current = null; exitCommand.current = null; setToolsFor(location.key) }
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
