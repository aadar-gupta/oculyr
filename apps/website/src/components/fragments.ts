import { apps, guides, products, site } from '../config.ts'

export const img = (name: string, alt: string, width: number, height: number, classes = '') =>
  `<img class="${classes}" src="/images/${name}" alt="${alt}" width="${width}" height="${height}" loading="lazy" decoding="async">`
export const icon = (name: string) => `<span class="icon icon-${name}" aria-hidden="true"></span>`
export const link = (href: string, label: string, kind = 'secondary') =>
  `<a class="button ${kind}" href="${href}">${label}${icon('arrow-up-right')}</a>`
export const openStudio = () => link(apps.studio, 'Open Studio')
export const openLive = () => link(apps.live, 'Open Live')
export const install = () => link('/install', 'Get Oculyr', 'primary')
export const section = (title: string, body: string) => `<section><h2>${title}</h2>${body}</section>`
export const steps = (items: readonly string[]) => `<ol>${items.map(item => `<li>${item}</li>`).join('')}</ol>`
export const list = (items: readonly string[]) => `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>`
export const details = (items: ReadonlyArray<readonly [string, string]>) =>
  items.map(([q, a]) => `<details class="answer"><summary>${q}</summary><p>${a}</p></details>`).join('')
export const guideCards = () => `<div class="guide-grid">${guides.map(([label, href, text]) =>
  `<a class="guide-card" href="${href}"><strong>${label} <span aria-hidden="true">↗</span></strong><p>${text}</p></a>`).join('')}</div>`

const logo = () => '<a class="brand" href="/"><img src="/images/eye.png" alt="" width="36" height="30">Oculyr</a>'
export function header() {
  return `<a href="#main" class="skip">Skip to content</a>
  <aside class="compatibility-banner"><button type="button" aria-haspopup="dialog" data-compatibility>Live requires Meta Ray-Ban Display · <u>Compatibility</u></button></aside>
  <dialog id="compatibility" aria-labelledby="compat-title">
    <h2 id="compat-title">Glasses compatibility</h2>
    <p>Studio runs in your browser. To see your cues in Oculyr Live, you need Meta Ray-Ban Display. Ray-Ban Meta glasses without a display cannot show cues.</p>
    <p>Use the touchpad on the right side of the glasses to navigate and select. Meta Neural Band is optional and lets you control Live with subtle hand gestures.</p>
    <form method="dialog"><button class="button primary">Close</button></form>
  </dialog>
  <header class="top"><div class="wrap top-inner">
  ${logo()}<nav aria-label="Main navigation" class="desktop-nav">
  <details class="products-menu"><summary>Products<svg class="menu-caret" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></summary><div class="dropdown">${products.map(p => `<a href="${p.href}"><strong>${p.name}</strong><small>${p.description}</small></a>`).join('')}</div></details>
  <a href="/getting-started">Getting started</a><a href="/changelog">Changelog</a><a href="/contact">Contact</a>
  </nav><div class="top-actions"><button type="button" class="theme" aria-label="Switch color theme" title="Switch color theme">◐</button>${openStudio()}${install()}</div>
  <details class="mobile-nav"><summary>Menu</summary><nav aria-label="Mobile navigation">
  ${products.map(p => `<a href="${p.href}">${p.name}</a>`).join('')}<a href="/#how-it-works">How it works</a><a href="/getting-started">Getting started</a><a href="/changelog">Changelog</a><a href="/support">Support</a><a href="/contact">Contact</a><a href="${apps.studio}">Open Studio</a><a href="/install">Get Oculyr</a></nav></details>
  </div></header>`
}

const footerGroups = [
  ['Products', [['Oculyr Live', '/live'], ['Oculyr Studio', '/studio']]],
  ['Resources', [['Installation', '/install'], ['Getting started', '/getting-started'], ['FAQ', '/faq'], ['Support', '/support'], ['Changelog', '/changelog']]],
  ['Legal', [['Privacy Policy', '/privacy'], ['Terms of Service', '/terms'], ['Data Deletion', '/data-deletion'], ['Contact', '/contact']]],
  ['Apps', [['Open Studio', apps.studio], ['Open Live', apps.live]]],
] as const

export function footer() {
  return `<footer><div class="wrap"><div class="footer-grid"><div>${logo()}<p>In sight. In sync.</p></div>
  ${footerGroups.map(([title, items]) => `<nav aria-label="${title}"><h2>${title}</h2>${items.map(([label, href]) => `<a href="${href}">${label}</a>`).join('')}</nav>`).join('')}
  </div><p class="copyright">© ${new Date().getUTCFullYear()} Oculyr</p></div></footer>`
}

export function metadata(path: string, name: string, description: string, draft = false) {
  const title = path === '/' ? 'Oculyr — In sight. In sync.' : `${name} | Oculyr`
  return { title, description, canonical: new URL(path, site).href, draft }
}
