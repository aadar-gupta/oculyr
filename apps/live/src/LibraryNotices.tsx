import { useReadoutFit } from './use-readout-fit'
import { Container, CornerRadius } from '@wearables-ui-toolkit/mrbd'
import { FeatureIcon, ScreenHeading } from './ScreenHeading'
import { useLiveMaterial, useLiveShape } from './live-material'
import folderIcon from '@wearables-ui-toolkit/icons/svg/folder__filled.svg'
import warningIcon from '@wearables-ui-toolkit/icons/svg/exclamationmarks__outline.svg'
import glassesIcon from '@wearables-ui-toolkit/icons/svg/eyeglasses__outline.svg'
import refreshIcon from '@wearables-ui-toolkit/icons/svg/arrowsrefresh__outline.svg'
import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { LiveButton as Button } from './live-theme'
import { formatSessionCode } from '@oculyr/shared-types'
import type { LibrarySnapshot, LibraryStore } from './library-store'
import { LibraryState } from './LibraryState'
import { LiveLoading } from './LiveLoading'
import { LibraryParent } from './LibraryParent'

const codeSizes = [TextStyle.NUMERAL2, TextStyle.HEADING1, TextStyle.BODY2_EMPHASIZED, TextStyle.META1]

function PairingCode({ code }: { code: string }) {
  const { viewport, readoutRef, style } = useReadoutFit(code, codeSizes)
  return <div className="pairing-code" ref={viewport}>
    <TextView as="span" ref={readoutRef} textStyle={style} textColor={TextColor.ACCENT} data-testid="glasses-code">
      {code}
    </TextView>
  </div>
}

function Notices({ library }: { library: LibrarySnapshot }) {
  return <>
    {library.issue && <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.issue}</TextView>}
    {library.storageIssue && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>{library.storageIssue}</TextView>}
  </>
}
export function StorageNotice({ library, store }: { library: LibrarySnapshot; store: LibraryStore }) {
  return <LibraryState title="Connection notice" actions={<>
    <Button title="Open library" data-oculyr-primary="" onActivate={() => store.dismissStorageNotice()} />
  </>}>
    <TextView as="p" textStyle={TextStyle.BODY2} role="alert">{library.storageIssue}</TextView>
  </LibraryState>
}
export function ConnectionState({ library, store, limited }: { library: LibrarySnapshot; store: LibraryStore; limited: boolean }) {
  const material = useLiveMaterial()
  const shape = useLiveShape(CornerRadius.LARGE)
  const connect = () => { void store.connect() }
  if (library.phase === 'disconnected' && !library.busy) {
    return <LibraryState welcome title="Connect glasses" actions={
      <div className="connect-target">
        {!limited && <span className="ready-pulse" aria-hidden="true" />}
        <Container material={material} shapeProvider={shape} data-oculyr-primary="" disabled={limited}
          onActivate={connect}>
          <div className="connect-pill">
            <FeatureIcon source={glassesIcon} />
            <TextView textStyle={TextStyle.BODY2}>Connect glasses</TextView>
          </div>
        </Container>
      </div>}>
      <Notices library={library} />
      {!library.issue && !library.storageIssue && <>
        <TextView as="h1" textStyle={TextStyle.BODY2_EMPHASIZED}>
          In sight. <span className="welcome-accent">In sync.</span>
        </TextView>
        <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
          Bring your lyrics and speeches from Oculyr Studio into view.
        </TextView>
      </>}
    </LibraryState>
  }
  const pending = library.phase === 'pairing' || library.phase === 'exchanging'
  return <LibraryState title={pending ? 'Connect code' : 'Connect glasses'} actions={pending
    ? <Button title="Cancel connection" data-oculyr-primary="" onActivate={() => { void store.cancelPairing() }} />
    : library.phase === 'error'
      ? <Button icon={refreshIcon} title="Retry connection" disabled={library.busy || limited} data-oculyr-primary="" onActivate={() => { void store.restore() }} />
      : <Button icon={glassesIcon} title="Connect glasses" disabled={library.busy || limited} data-oculyr-primary="" onActivate={connect} />}>
    {library.ticket ? <div className="approval-copy">
      <TextView as="h1" textStyle={TextStyle.META1}>Awaiting approval...please keep Oculyr Live open during this process.</TextView>
      <PairingCode code={formatSessionCode(library.ticket.code)} />
      <TextView as="p" textStyle={TextStyle.META1}>In Studio, click Connect glasses, enter this code and then approve account access.</TextView>
      <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
        Expires at {new Date(library.ticket.expiresAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.
      </TextView>
    </div> : library.busy ? <LiveLoading label={library.phase === 'restoring' ? 'Checking your remembered connection…'
      : library.phase === 'exchanging' ? 'Completing account connection…' : 'Connecting…'} />
      : <TextView as="p" textStyle={TextStyle.BODY2}>
        {library.phase === 'error' ? 'Retry your remembered connection, or disconnect in Settings to start over.'
          : 'Connect your glasses.'}
      </TextView>}
    {!pending && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
      Read-only access is remembered until you disconnect or revoke it in Studio.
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
  </>}>
    {!library.busy && <FeatureIcon source={library.issue ? warningIcon : folderIcon} />}
    {library.busy ? <LiveLoading label="Loading saved library…" /> : <ScreenHeading title={
      library.issue ? 'Unable to refresh library'
        : folder ? library.currentFolder?.name ?? 'Folder' : 'Your library is empty.'} />}
    {folder && !library.issue && !library.busy && <TextView as="p" textStyle={TextStyle.META1}>This folder has no saved texts or subfolders.</TextView>}
    {!library.busy && !library.issue && <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
      {folder ? 'Save a text in this folder in Studio, then refresh here.'
        : 'Create your first text in Oculyr Studio.'}
    </TextView>}
    <Notices library={library} />
  </LibraryState>
}
