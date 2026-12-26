import { Link } from 'react-router-dom'
import { boundedNavigation } from './live-navigation'
import { ScrollView, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { legalPages } from '../../website/src/legal.ts'
import { site } from '../../website/src/config.ts'
import { LivePage } from './live-theme'

// Keep website markup out of the wearable UI and resolve links against the correct host.
export function LegalPage({ name }: { name: 'privacy' | 'terms' }) {
  const page = legalPages[name]
  const doc = new DOMParser().parseFromString(page.body, 'text/html')
  return <LivePage headerText={page.title} enableSystemBarInset={false}>
    <ScrollView insetForHeader ariaLabel={page.title} tabIndex={0} data-oculyr-primary="">
      <article className="legal-copy">
        <TextView as="h1" textColor={TextColor.ACCENT} textStyle={TextStyle.BODY2_EMPHASIZED}>{page.title}</TextView>
        <TextView as="p" textStyle={TextStyle.META1}>{page.category}</TextView>
        {Array.from(doc.querySelectorAll('h2, p'), (block, index) => block.tagName === 'H2'
          ? <TextView key={index} as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{block.textContent}</TextView>
          : <TextView key={index} as="p" textStyle={TextStyle.BODY2}>
              {Array.from(block.childNodes, (node, child) => {
                if (!(node instanceof HTMLAnchorElement)) return node.textContent
                const href = node.getAttribute('href')!
                if (href === '/privacy') return <Link key={child} to={href} {...boundedNavigation()}>{node.textContent}</Link>
                return <a key={child} href={new URL(href, site).href}>{node.textContent}</a>
              })}
            </TextView>)}
      </article>
    </ScrollView>
  </LivePage>
}
