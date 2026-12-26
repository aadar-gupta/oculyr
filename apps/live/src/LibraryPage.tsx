import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { ButtonRail, IconTintColor, ListItem, TextColor, TextStyle, TextView, VerticalList } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle, PageHandle } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { DisplaySizeContext, useLive } from './context'
import { LiveButton as Button, LivePage } from './live-theme'
import { useLiveRowMaterials, useLiveShape } from './live-material'
import { boundedNavigation } from './live-navigation'
import { LibraryState } from './LibraryState'
import { ConnectionState, EmptyLibrary, StorageNotice } from './LibraryNotices'
import refreshIcon from '@wearables-ui-toolkit/icons/svg/arrowsrefresh__outline.svg'
import folderIcon from '@wearables-ui-toolkit/icons/svg/folder__filled.svg'
import speechIcon from '@wearables-ui-toolkit/icons/svg/speechbubble__filled.svg'
import songIcon from './assets/song-note.svg'
import { LiveLoading } from './LiveLoading'
import { LibraryParent } from './LibraryParent'
export function LibraryPage() {
  const live = useLive()
  const displaySize = useContext(DisplaySizeContext)
  const { folderId } = useParams()
  const navigate = useNavigate()
  const library = live.library
  const store = live.libraryStore
  const folder = folderId ?? null
  const cached = store?.location(folder)
  const view = library && library.folderId !== folder ? { ...library,
    ...(cached ?? { folders: [], texts: [], currentFolder: null, parentFolder: null, foldersCursor: null, textsCursor: null }),
    folderId: folder, busy: !cached, issue: null } : library
  const [focusedId, setFocusedId] = useState<string>()
  const [now, setNow] = useState(Date.now)
  const moreAction = useRef<ButtonHandle>(null)
  const refreshAction = useRef<ButtonHandle>(null)
  // The list mounts after connection, independently of this route.
  const [headerHeight, setHeaderHeight] = useState<number>()
  const pageRef = useCallback((page: PageHandle | null) => {
    if (page) setHeaderHeight(page.getHeaderHeight())
  }, [])
  const rowMaterials = useLiveRowMaterials([
    ...(view?.folders.map(item => `folder:${item.id}`) ?? []),
    ...(view?.texts.map(item => `text:${item.id}`) ?? []),
  ])
  const shape = useLiveShape()
  const active = live.activePath === (folder ? `/folders/${folder}` : '/')
  useEffect(() => {
    store?.setPairingActive(true)
    return () => store?.setPairingActive(false)
  }, [store])
  useEffect(() => {
    if (active && library?.phase === 'connected') store?.visit(folder)
  }, [store, folder, active, library?.phase])
  useEffect(() => {
    const deadline = library?.cooldownUntil ?? 0
    if (deadline <= Date.now()) return
    const timer = setTimeout(() => setNow(Date.now()), deadline - Date.now())
    return () => clearTimeout(timer)
  }, [library?.cooldownUntil])
  if (!store || !library || !view) return <LibraryState title="Connect glasses" actions={null}>
    <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{live.receiveIssue}</TextView>
  </LibraryState>
  const limited = library.cooldownUntil > now
  if (library.phase !== 'connected') return <ConnectionState library={library} store={store} limited={limited} />
  if (library.storageIssue) return <StorageNotice library={library} store={store} />
  const folders = view.folders
  const rows = [...folders, ...view.texts]
  const position = Math.max(0, rows.findIndex(row => row.id === focusedId)) + 1
  const hasMore = Boolean(view.foldersCursor || view.textsCursor)
  const showLabels = displaySize >= 580 && !folder && !hasMore
  if (view.issue || !rows.length) return <EmptyLibrary library={view} store={store} folder={folder} limited={limited} />
  async function open(id: string) {
    if (await store!.open(id)) navigate(`/scripts/${id}`, boundedNavigation())
  }
  async function more() {
    const restoreFocus = moreAction.current?.getElement() === document.activeElement
    await store!.browse(folder, view!.foldersCursor ? 'folders' : 'texts')
    const current = store!.getSnapshot()
    if (restoreFocus && !(current.foldersCursor || current.textsCursor)) {
      refreshAction.current?.getElement()?.focus({ preventScroll: true })
    }
  }
  return <LivePage ref={pageRef} headerText={view.currentFolder?.name ?? 'Library'} enableSystemBarInset={false}>
    <div className="live-action-shell library-shell">
      <div className="library-position screen-heading">
        <TextView as="h1" className="sync-track-title" textStyle={TextStyle.META1}>{view.currentFolder?.name ?? 'Library'}</TextView>
        <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>{position} / {rows.length}{hasMore ? '+' : ''}</TextView>
      </div>
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel={folder ? 'Folder contents' : 'Saved library'}>
        {folders.map((item, index) => <ListItem className="glass-row" key={item.id} onFocus={() => setFocusedId(item.id)}
          iconTintColor={item.id === rows[position - 1]?.id ? IconTintColor.ACCENT : IconTintColor.PRIMARY}
          title={item.name} icon={folderIcon} titleContentDescription={`${item.name} Folder`}
          material={rowMaterials.get(`folder:${item.id}`)} shapeProvider={shape}
          data-oculyr-primary={index === 0 ? '' : undefined} disabled={view.busy}
          onActivate={() => navigate(`/folders/${item.id}`, boundedNavigation())} />)}
        {view.texts.map((item, index) => <ListItem className="glass-row" key={item.id} onFocus={() => setFocusedId(item.id)}
          iconTintColor={item.id === rows[position - 1]?.id ? IconTintColor.ACCENT : IconTintColor.PRIMARY}
          title={item.title} titleContentDescription={`${item.title} ${item.textType === 'song' ? 'Song' : 'Speech'}`}
          icon={item.textType === 'song' ? songIcon : speechIcon}
          material={rowMaterials.get(`text:${item.id}`)} shapeProvider={shape}
          data-oculyr-primary={!folders.length && index === 0 ? '' : undefined}
          disabled={view.busy}
          onActivate={() => { void open(item.id) }} />)}
      </VerticalList>
      <div className="live-action-dock">
        {view.busy && <LiveLoading label="Loading saved library…" />}
        <ButtonRail>
        <LibraryParent library={view} />
        {hasMore && <Button ref={moreAction} title="More items" disabled={view.busy || limited}
          onActivate={() => { void more() }} />}
        <Button alwaysShowText={showLabels} ref={refreshAction} title="Refresh library" icon={refreshIcon} disabled={view.busy || limited} onActivate={() => { void store.browse(folder) }} />
      </ButtonRail></div>
    </div>
  </LivePage>
}
