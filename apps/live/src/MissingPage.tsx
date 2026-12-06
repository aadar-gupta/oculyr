import { usePageHeaderMeasurement } from './page-layout'
import { LivePage as Page } from './live-theme'
import { ScrollView, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'

export function MissingPage() {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  return (
    <Page ref={pageRef} showHeader={false} headerText="Unavailable" enableSystemBarInset={false}>
      <ScrollView insetForHeader headerHeight={headerHeight} tabIndex={0} ariaLabel="Unavailable script">
        <div className="live-copy">
          <TextView as="p" textStyle={TextStyle.BODY2}>This sample is unavailable.</TextView>
        </div>
      </ScrollView>
    </Page>
  )
}
