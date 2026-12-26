import glassesIcon from '@wearables-ui-toolkit/icons/svg/eyeglasses__outline.svg'
import refreshIcon from '@wearables-ui-toolkit/icons/svg/arrowsrefresh__outline.svg'
import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { LiveButton as Button } from './live-theme'
import { formatSessionCode } from '@oculyr/shared-types'
import type { LibrarySnapshot, LibraryStore } from './library-store'
import { LibraryState } from './LibraryState'
import { LiveLoading } from './LiveLoading'
import { LibraryParent } from './LibraryParent'

function Notices({ library }: { library: LibrarySnapshot }) {
  return <>
    {library.issue && <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.issue}</TextView>}
    {library.storageIssue && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{library.storageIssue}</TextView>}
  </>
}
export function StorageNotice({ library, store }: { library: LibrarySnapshot; store: LibraryStore }) {
  return <LibraryState title="Connection notice" actions={<>
    <Button title="Open library" data-oculyr-primary="" onActivate={() => store.dismissStorageNotice()} />
    <Button icon={glassesIcon} title="Disconnect glasses" onActivate={() => { void store.disconnect() }} />
  </>}>
    <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.storageIssue}</TextView>
  </LibraryState>
}
export function ConnectionState({ library, store, limited }: { library: LibrarySnapshot; store: LibraryStore; limited: boolean }) {
  const pending = library.phase === 'pairing' || library.phase === 'exchanging'
  return <LibraryState title={pending ? 'Connect code' : 'Connect glasses'} actions={pending
    ? <Button title="Cancel connection" data-oculyr-primary="" onActivate={() => { void store.cancelPairing() }} />
    : library.phase === 'error'
      ? <><Button icon={refreshIcon} title="Retry connection" disabled={library.busy || limited} data-oculyr-primary="" onActivate={() => { void store.restore() }} />
        <Button icon={glassesIcon} title="Disconnect glasses" onActivate={() => { void store.disconnect() }} /></>
      : <Button icon={glassesIcon} title="Connect glasses" disabled={library.busy || limited} data-oculyr-primary="" onActivate={() => { void store.connect() }} />}>
    {library.ticket ? <>
      <TextView as="p" textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>CONNECTION CODE</TextView>
      <TextView as="p" textStyle={TextStyle.BODY2_EMPHASIZED} textColor={TextColor.ACCENT} data-testid="glasses-code">{formatSessionCode(library.ticket.code)}</TextView>
      <TextView as="p" textStyle={TextStyle.BODY2}>In Studio, choose Connect glasses, enter this code and approve account access.</TextView>
      <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
        Expires at {new Date(library.ticket.expiresAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. Keep Live open while approving.
      </TextView>
    </> : library.busy ? <LiveLoading label={library.phase === 'restoring' ? 'Checking your remembered connection…'
      : library.phase === 'exchanging' ? 'Completing account connection…' : 'Creating a connection code…'} />
      : <TextView as="p" textStyle={TextStyle.BODY2}>
        {library.phase === 'error' ? 'Retry your remembered connection, or disconnect to start over.'
          : 'Connect once to browse your saved files and folders.'}
      </TextView>}
    {!pending && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
      Read-only access is remembered until you disconnect or revoke it in Studio. This site’s JavaScript can access the credential; it is not hardware-protected. Files and playback stay in memory.
    </TextView>}
    <Notices library={library} />
  </LibraryState>
}
export function EmptyLibrary({ library, store, folder, limited }: {
  library: LibrarySnapshot; store: LibraryStore; folder: string | null; limited: boolean
}) {
  return <LibraryState title="Library" actions={<>
    <LibraryParent library={library} />
    <Button icon={refreshIcon} title="Refresh library" data-oculyr-primary="" disabled={library.busy || limited} onActivate={() => { void store.browse(folder) }} />
    <Button icon={glassesIcon} title="Disconnect glasses" onActivate={() => { void store.disconnect() }} />
  </>}>
    {library.busy ? <LiveLoading label="Loading saved library…" /> : <TextView as="p" textStyle={TextStyle.BODY2}>
      {library.issue ? 'Library needs attention.'
        : folder ? 'This folder has no saved texts or subfolders.' : 'Your saved library is empty.'}
    </TextView>}
    {!library.busy && !library.issue && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
      {folder ? 'Save a text in this folder in Studio, then refresh here.'
        : 'Save a text in Studio, then refresh here. Unsaved drafts won’t appear.'}
    </TextView>}
    <Notices library={library} />
  </LibraryState>
}
