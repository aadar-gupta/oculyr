import { useEffect, useRef, useState } from 'react'
import { ButtonRail, ListItem, TextStyle, TextView, VerticalList } from '@wearables-ui-toolkit/mrbd'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { useLive } from './context'
import { LiveButton as Button, LivePage } from './live-theme'
import { useLiveRowMaterials, useLiveShape } from './live-material'
import { usePageHeaderMeasurement } from './page-layout'
import { boundedNavigation } from './live-navigation'
import { LibraryState } from './LibraryState'
import { ConnectionState, EmptyLibrary, StorageNotice } from './LibraryNotices'
import folderIcon from '@wearables-ui-toolkit/icons/svg/folder__filled.svg'
import speechIcon from '@wearables-ui-toolkit/icons/svg/speechbubble__filled.svg'
import songIcon from './assets/song-note.svg'
import { LiveLoading } from './LiveLoading'
import { LibraryParent } from './LibraryParent'
export function LibraryPage() {
  const live = useLive()
  const { folderId } = useParams()
  const navigate = useNavigate()
  const library = live.library
  const store = live.libraryStore
  const folder = folderId ?? null
  const cached = store?.location(folder)
  const view = library && library.folderId !== folder ? { ...library,
    ...(cached ?? { folders: [], texts: [], currentFolder: null, parentFolder: null, foldersCursor: null, textsCursor: null }),
    folderId: folder, busy: !cached, issue: null } : library
  const [now, setNow] = useState(Date.now)
  const moreAction = useRef<ButtonHandle>(null)
  const refreshAction = useRef<ButtonHandle>(null)
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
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
  const hasRows = folders.length + view.texts.length > 0
  const hasMore = Boolean(view.foldersCursor || view.textsCursor)
  if (view.issue || !hasRows) return <EmptyLibrary library={view} store={store} folder={folder} limited={limited} />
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
    <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel={folder ? 'Folder contents' : 'Saved library'}>
        {folders.map((item, index) => <ListItem key={item.id} title={item.name} icon={folderIcon} titleContentDescription={`${item.name} Folder`}
          material={rowMaterials.get(`folder:${item.id}`)} shapeProvider={shape}
          data-oculyr-primary={index === 0 ? '' : undefined} disabled={view.busy}
          onActivate={() => navigate(`/folders/${item.id}`, boundedNavigation())} />)}
        {view.texts.map((item, index) => <ListItem key={item.id} title={item.title} titleContentDescription={`${item.title} ${item.textType === 'song' ? 'Song' : 'Speech'}`}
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
        <Button ref={refreshAction} title="Refresh library" disabled={view.busy || limited} onActivate={() => { void store.browse(folder) }} />
        <Button title="Disconnect glasses" onActivate={() => { void store.disconnect() }} />
      </ButtonRail></div>
    </div>
  </LivePage>
}
