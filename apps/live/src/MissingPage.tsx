import { usePageHeaderMeasurement } from './page-layout'
import { LivePage as Page } from './live-theme'
import { ScrollView, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'

export function MissingPage() {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  return (
    <Page ref={pageRef} showHeader={false} headerText="Unavailable" enableSystemBarInset={false}>
      <ScrollView insetForHeader headerHeight={headerHeight} tabIndex={0} ariaLabel="Unavailable script">
        <div className="live-copy">
          <TextView as="p" textStyle={TextStyle.BODY2}>This text is not in an active session. Return Home to receive a fresh Studio QR.</TextView>
        </div>
      </ScrollView>
    </Page>
  )
}
