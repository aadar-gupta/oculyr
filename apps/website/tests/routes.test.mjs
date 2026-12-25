import { strict as assert } from 'node:assert'
import { statSync } from 'node:fs'
import { test } from 'node:test'
import { renderPage, routes } from '../src/render.ts'
import { changes } from '../src/changelog.ts'
import { contactEmail, demoVideo, liveListing } from '../src/config.ts'

const root = new URL('../public/', import.meta.url)

test('all 17 pages have unique SEO and one primary heading', () => {
  assert.equal(Object.keys(routes).length, 17)
  const titles = new Set()
  for (const key of Object.keys(routes)) {
    const page = renderPage(key)
    assert.ok(!titles.has(page.title))
    titles.add(page.title)
    assert.ok(page.description.length > 20)
    assert.equal(page.canonical, 'https://oculyr.app/' + key)
    assert.equal([...page.html.matchAll(/<h1>/g)].length, 1)
  }
})

test('product histories are dated, ordered and link to source commits', () => {
  const html = renderPage('changelog').html
  assert.match(html, /id="studio"/)
  assert.match(html, /id="live"/)
  assert.match(html, /not independently verified deployment dates/)
  for (const product of ['studio', 'live']) {
    assert.ok(changes[product].length >= 5)
    let previous = '9999-12-31'
    for (const change of changes[product]) {
      assert.ok(change.date <= previous)
      previous = change.date
      assert.ok(change.title && change.summary && change.commits.length)
      for (const hash of change.commits) {
        assert.match(hash, /^[0-9a-f]{7}$/)
        assert.equal(new Date(change.date).toISOString().slice(0, 10), change.date)
        assert.ok(html.includes(`https://github.com/aadar-gupta/oculyr/commit/${hash}`))
      }
    }
    assert.ok(renderPage(product).html.includes(`/changelog#${product}`))
    assert.ok(renderPage('').html.includes(`/changelog#${product}`))
  }
})

test('first run connects product overviews to the dedicated installation instructions', () => {
  const first = routes['getting-started'].body
  for (const product of ['studio', 'live']) {
    assert.ok(first.includes(`href="/${product}"`))
    assert.match(routes[product].body, /href="\/install"/)
    assert.match(routes[product].body, /href="\/getting-started"/)
  }
  assert.match(first, /href="\/install"/)
  assert.match(routes.install.body, /install-qr.png/)
  assert.doesNotMatch(routes.install.body, /New text|Save text|Start a performance/)
  assert.doesNotMatch(renderPage('').html, /href="\/guides"/)
})

test('current guides explain account authority, selected saves and memory-only writing', () => {
  for (const key of ['', 'live', 'studio', 'install', 'getting-started', 'guides/studio', 'guides/live', 'guides/sharing']) {
    const { html } = renderPage(key)
    assert.match(html, /Connect glasses|Connect your glasses/i)
    assert.doesNotMatch(html, /Send to Live|<strong>Start session<\/strong>/)
  }
  assert.match(renderPage('guides/sharing').html, /all saved files and folders/)
  assert.match(renderPage('guides/sharing').html, /cannot erase text already downloaded/)
  assert.match(renderPage('guides/studio').html, /Moving a text saves that text’s pending writing and settings/)
  assert.match(renderPage('guides/studio').html, /Other drafts stay unsaved/)
  assert.match(renderPage('guides/live').html, /Private library listings, texts and playback are never stored there/)
})

test('demo and product previews do not load third parties or retired imagery in initial markup', () => {
  const { html } = renderPage('')
  const start = routes['getting-started'].body
  assert.match(html, /<video [^>]*src="\/oculyr-demo.mp4"/)
  assert.ok(start.includes(`src="${demoVideo.embed}"`))
  assert.ok(start.includes(`href="${demoVideo.url}"`))
  assert.doesNotMatch(start, /data-load-video|<video /)
  assert.doesNotMatch(html, /<iframe|data-demo|See what a cue feels like|rel="preconnect"/)
  assert.match(html, /src="\/images\/studio\/library.png"/)
  const screens = Object.values(routes).flatMap(page =>
    [...page.body.matchAll(/src="\/images\/studio\/([a-z-]+)\.png"/g)].map(match => match[1]))
  assert.deepEqual(screens.sort(), ['connect', 'library', 'move', 'settings', 'sign-in', 'song-edit', 'speech-edit'])
  assert.match(html, /Sample Live performance preview/)
  for (const key of Object.keys(routes)) {
    const page = renderPage(key).html
    if (key) assert.doesNotMatch(page, /glasses(?:-small)?\.webp/)
    assert.doesNotMatch(page, /\/images\/(?:stage\.webp|speaker\.webp|social\.jpg)/)
    if (key !== 'getting-started') assert.doesNotMatch(page, /(?:src|srcset)="https:\/\/(?:i\.ytimg|www\.youtube)/)
    assert.doesNotMatch(page, /Concept imagery|concept photograph|\/#demo"/i)
  }
  const live = renderPage('live').html
  assert.ok(live.includes(`href="${liveListing}"`))
  assert.match(live, /third-party app directory/)
  assert.ok(!routes.install.body.includes(liveListing))
})

test('contact and legal drafts provide the requested email without collecting a form', () => {
  for (const key of ['contact', 'privacy']) {
    assert.ok(renderPage(key).html.includes(`href="mailto:${contactEmail}"`))
  }
  assert.doesNotMatch(routes.contact.body, /<form/)
  assert.doesNotMatch(routes['data-deletion'].body, /mailto:/)
  assert.match(routes['data-deletion'].body, /Permanently delete account/)
  assert.match(renderPage('contact').html, /Do not send passwords/)
  assert.match(renderPage('privacy').html, /not a promise of anonymous or tracking-free viewing/)
})

test('navigation destinations, fragments and images resolve locally', () => {
  for (const key of Object.keys(routes)) {
    const { html } = renderPage(key)
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      if (!href.startsWith('/') && !href.startsWith('#')) continue
      if (href.endsWith('.mp4') || href.startsWith('/images/studio/')) {
        assert.ok(statSync(new URL(href.slice(1), root)).isFile(), href)
        continue
      }
      const [target, anchor] = href.split('#')
      const destination = target.startsWith('/') ? target.slice(1) : key
      assert.ok(Object.hasOwn(routes, destination), key + ' → ' + href)
      if (anchor) assert.ok(renderPage(destination).html.includes('id="' + anchor + '"'), href)
    }
    for (const [, image] of html.matchAll(/(?:src="|srcset="|poster="|, )(\/(?:images\/|oculyr-demo\.)[^" ,]+)/g)) {
      assert.ok(statSync(new URL(image.slice(1), root)).isFile(), image)
    }
  }
})

test('legal pages render publicly as drafts', () => {
  for (const key of ['privacy', 'terms', 'data-deletion']) {
    const { html, draft } = renderPage(key)
    assert.ok(draft)
    assert.match(html, /On this page/)
    assert.match(html, /Legal review draft/)
  }
})
