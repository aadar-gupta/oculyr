import { Button, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { formatSessionCode } from '@oculyr/shared-types'
import type { LibrarySnapshot, LibraryStore } from './library-store'
import { LibraryState } from './LibraryState'

function Notices({ library }: { library: LibrarySnapshot }) {
  return <>
    {library.issue && <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.issue}</TextView>}
    {library.storageIssue && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{library.storageIssue}</TextView>}
  </>
}
export function StorageNotice({ library, store }: { library: LibrarySnapshot; store: LibraryStore }) {
  return <LibraryState title="Connection notice" actions={<>
    <Button title="Open library" data-oculyr-primary="" onClick={() => store.dismissStorageNotice()} />
    <Button title="Disconnect glasses" onClick={() => { void store.disconnect() }} />
  </>}>
    <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.storageIssue}</TextView>
  </LibraryState>
}
export function ConnectionState({ library, store, limited }: { library: LibrarySnapshot; store: LibraryStore; limited: boolean }) {
  const pending = library.phase === 'pairing' || library.phase === 'exchanging'
  return <LibraryState title={pending ? 'Connect code' : 'Connect glasses'} actions={pending
    ? <Button title="Cancel connection" data-oculyr-primary="" onClick={() => { void store.cancelPairing() }} />
    : library.phase === 'error'
      ? <><Button title="Retry connection" disabled={library.busy || limited} data-oculyr-primary="" onClick={() => { void store.restore() }} />
        <Button title="Disconnect glasses" onClick={() => { void store.disconnect() }} /></>
      : <Button title="Connect glasses" disabled={library.busy || limited} data-oculyr-primary="" onClick={() => { void store.connect() }} />}>
    {library.ticket ? <>
      <TextView as="p" textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>CONNECTION CODE</TextView>
      <TextView as="p" textStyle={TextStyle.BODY2_EMPHASIZED} data-testid="glasses-code">{formatSessionCode(library.ticket.code)}</TextView>
      <TextView as="p" textStyle={TextStyle.BODY2}>Enter this code in Studio’s Connect glasses flow. It expires in ten minutes.</TextView>
      <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Studio’s approval screen is coming in Phase 2.</TextView>
    </> : <TextView as="p" textStyle={TextStyle.BODY2}>
      {library.phase === 'restoring' ? 'Checking your remembered connection…'
        : library.phase === 'exchanging' ? 'Completing account connection…'
        : library.busy ? 'Creating a connection code…' : 'Browse your saved files and folders from these glasses.'}
    </TextView>}
    {!pending && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
      This browser remembers a read-only account credential until disconnected or revoked. It is accessible to this site’s JavaScript, not hardware-protected. Files stay in memory only.
    </TextView>}
    <Notices library={library} />
  </LibraryState>
}
export function EmptyLibrary({ library, store, folder, limited }: {
  library: LibrarySnapshot; store: LibraryStore; folder: string | null; limited: boolean
}) {
  return <LibraryState title="Library" actions={<>
    <Button title="Refresh library" data-oculyr-primary="" disabled={library.busy || limited} onClick={() => { void store.browse(folder) }} />
    <Button title="Disconnect glasses" onClick={() => { void store.disconnect() }} />
  </>}>
    <TextView as="p" textStyle={TextStyle.BODY2}>
      {library.busy ? 'Loading saved library…' : library.issue ? 'Library needs attention.'
        : folder ? 'This folder has no saved texts.' : 'Your saved library is empty.'}
    </TextView>
    <Notices library={library} />
  </LibraryState>
}
