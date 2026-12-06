import { Page, ScrollView, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'

export function MissingPage() {
  return (
    <Page headerText="Unavailable" enableSystemBarInset={false}>
      <ScrollView insetForHeader tabIndex={0} ariaLabel="Unavailable script">
        <div className="live-copy">
          <TextView as="p" textStyle={TextStyle.BODY2}>This sample is unavailable.</TextView>
        </div>
      </ScrollView>
    </Page>
  )
}
