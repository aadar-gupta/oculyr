import { strict as assert } from 'node:assert'
import { statSync } from 'node:fs'
import { test } from 'node:test'
import { renderPage, routes } from '../src/render.ts'

const root = new URL('../public/', import.meta.url)

test('all 18 pages have unique SEO and one primary heading', () => {
  assert.equal(Object.keys(routes).length, 18)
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

test('navigation destinations, fragments and images resolve locally', () => {
  for (const key of Object.keys(routes)) {
    const { html } = renderPage(key)
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      if (!href.startsWith('/') && !href.startsWith('#')) continue
      const [target, anchor] = href.split('#')
      const destination = target.startsWith('/') ? target.slice(1) : key
      assert.ok(Object.hasOwn(routes, destination), key + ' → ' + href)
      if (anchor) assert.ok(renderPage(destination).html.includes('id="' + anchor + '"'), href)
    }
    for (const [, image] of html.matchAll(/(?:src="|srcset="|, )(\/images\/[^" ,]+)/g)) {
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
