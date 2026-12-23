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
export function LibraryPage() {
  const live = useLive()
  const { folderId } = useParams()
  const navigate = useNavigate()
  const library = live.library
  const store = live.libraryStore
  const [now, setNow] = useState(Date.now)
  const moreAction = useRef<ButtonHandle>(null)
  const refreshAction = useRef<ButtonHandle>(null)
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const rowMaterials = useLiveRowMaterials([
    ...(library?.folders.map(item => `folder:${item.id}`) ?? []),
    ...(library?.texts.map(item => `text:${item.id}`) ?? []),
  ])
  const shape = useLiveShape()
  const folder = folderId ?? null
  useEffect(() => {
    store?.setPairingActive(true)
    return () => store?.setPairingActive(false)
  }, [store])
  useEffect(() => {
    if (library?.phase === 'connected' && !library.busy && library.folderId !== folder) void store?.browse(folder)
  }, [store, folder, library?.phase, library?.busy, library?.folderId])
  useEffect(() => {
    const deadline = library?.cooldownUntil ?? 0
    if (deadline <= Date.now()) return
    const timer = setTimeout(() => setNow(Date.now()), deadline - Date.now())
    return () => clearTimeout(timer)
  }, [library?.cooldownUntil])
  if (!store || !library) return <LibraryState title="Connect glasses" actions={null}>
    <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{live.receiveIssue}</TextView>
  </LibraryState>
  const limited = library.cooldownUntil > now
  if (library.phase !== 'connected') return <ConnectionState library={library} store={store} limited={limited} />
  if (library.storageIssue) return <StorageNotice library={library} store={store} />
  const folders = folder === null ? library.folders : []
  const hasRows = folders.length + library.texts.length > 0
  const hasMore = Boolean(folder === null && library.foldersCursor || library.textsCursor)
  if (library.issue || !hasRows) return <EmptyLibrary library={library} store={store} folder={folder} limited={limited} />
  async function open(id: string) {
    if (await store!.open(id)) navigate(`/scripts/${id}`, boundedNavigation())
  }
  async function more() {
    const restoreFocus = moreAction.current?.getElement() === document.activeElement
    await store!.browse(folder, folder === null && library!.foldersCursor ? 'folders' : 'texts')
    const current = store!.getSnapshot()
    if (restoreFocus && !(folder === null && current.foldersCursor || current.textsCursor)) {
      refreshAction.current?.getElement()?.focus({ preventScroll: true })
    }
  }
  return <LivePage ref={pageRef} headerText={folder ? 'Folder' : 'Library'} enableSystemBarInset={false}>
    <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel={folder ? 'Folder texts' : 'Saved library'}>
        {folders.map((item, index) => <ListItem key={item.id} title={item.name} icon={folderIcon} titleContentDescription={`${item.name} Folder`}
          material={rowMaterials.get(`folder:${item.id}`)} shapeProvider={shape}
          data-oculyr-primary={index === 0 ? '' : undefined} disabled={library.busy}
          onActivate={() => navigate(`/folders/${item.id}`, boundedNavigation())} />)}
        {library.texts.map((item, index) => <ListItem key={item.id} title={item.title} titleContentDescription={`${item.title} ${item.textType === 'song' ? 'Song' : 'Speech'}`}
          icon={item.textType === 'song' ? songIcon : speechIcon}
          material={rowMaterials.get(`text:${item.id}`)} shapeProvider={shape}
          data-oculyr-primary={!folders.length && index === 0 ? '' : undefined}
          disabled={library.busy}
          onActivate={() => { void open(item.id) }} />)}
      </VerticalList>
      <div className="live-action-dock">
        {library.busy && <LiveLoading label="Loading saved library…" />}
        <ButtonRail>
        {hasMore && <Button ref={moreAction} title="More items" disabled={library.busy || limited}
          onActivate={() => { void more() }} />}
        <Button ref={refreshAction} title="Refresh library" disabled={library.busy || limited} onActivate={() => { void store.browse(folder) }} />
        <Button title="Disconnect glasses" onActivate={() => { void store.disconnect() }} />
      </ButtonRail></div>
    </div>
  </LivePage>
}
