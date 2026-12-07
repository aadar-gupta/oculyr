import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import SafeAuthReporter, { assertNoAuthCaptures, authJUnit, hasSecrets, redactSecrets, scanAuthReports, validateAuthJUnit } from './secret-redaction.mjs'

test('QR claim capabilities, device tokens and JWTs are suppressed without printing matched values', () => {
  const fixtures = ['oculyr_claim_v1_' + 'A'.repeat(43), 'oculyr_device_v1_' + 'A'.repeat(43),
    'eyJmaXh0dXJlIjox.e30.signature', 'non-authorizing-private-fixture']
  for (const value of fixtures) {
    const text = JSON.stringify({ fixture: value })
    assert.equal(hasSecrets(text, [fixtures[3]]), true)
    assert.equal(redactSecrets(text, [fixtures[3]]).includes(value), false)
  }
  assert.equal(hasSecrets('oculyr_claim_v1_partial_fixture'), true)
  assert.equal(hasSecrets('oculyr-session:1:public-locator:ABCDEF23'), false)
  assert.equal(hasSecrets('{"state":"ready","version":1}'), false)
  assert.equal(redactSecrets('postgresql://non-authorizing.invalid/database').includes('postgresql:'), false)
})

// All malicious content is synthetic, non-authorizing fixture data.
const privateFixture = 'oculyr_claim_v1_non_authorizing_fixture'
const encoded = Buffer.from(privateFixture).toString('base64')
const safe = () => authJUnit(['passed', 'failed', 'skipped'])

test('assertion locations admit only exact repository stack frames and bounded line numbers', () => {
  const file = fileURLToPath(new URL('../apps/studio/e2e-auth/offers.spec.ts', import.meta.url))
  for (const frame of [`    at ${file}:234:9`, `    at ${encoded} (${file}:234:9)`]) {
    const reporter = new SafeAuthReporter()
    reporter.onTestEnd({ location: { file, line: 41 } }, { status: 'failed',
      errors: [{ stack: `Error: ${encoded}\n${frame}`, get message() { throw new Error('Private message read') } }], attachments: [] })
    const xml = reporter.report({ status: 'failed' })
    assert.match(xml, /file="offers\.spec\.ts" line="234"/)
    assert.equal(xml.includes(encoded), false)
    validateAuthJUnit(Buffer.from(xml))
  }
  for (const frame of [`${file}:234:9`, '    at /untrusted/offers.spec.ts:234:9',
    `    at ${file}:1000001:9`, `    at ${file}:234:9 ${encoded}`]) {
    const reporter = new SafeAuthReporter()
    reporter.onTestEnd({ location: { file, line: 41 } }, { status: 'failed', error: { stack: frame }, attachments: [] })
    assert.match(reporter.report({ status: 'failed' }), /file="offers\.spec\.ts" line="41"/)
  }
})

test('canonical Auth JUnit preserves counts and outcomes without diagnostic channels', () => {
  assert.deepEqual(validateAuthJUnit(Buffer.from(safe())), { tests: 3, failures: 1, skipped: 1 })
  assert.deepEqual(validateAuthJUnit(Buffer.from(authJUnit(['passed', 'passed']))), { tests: 2, failures: 0, skipped: 0 })
  assert.throws(() => authJUnit([]))
  assert.throws(() => authJUnit([encoded]))
})

test('safe reports retain only fixed source filenames and integer lines for diagnosis', () => {
  const report = authJUnit(['failed'], [{ file: 'auth.spec.ts', line: 123 }])
  assert.match(report, /file="auth\.spec\.ts" line="123"/)
  assert.deepEqual(validateAuthJUnit(Buffer.from(report)), { tests: 1, failures: 1, skipped: 0 })
  for (const location of [{ file: encoded, line: 123 }, { file: 'auth.spec.ts', line: encoded },
    { file: '../auth.spec.ts', line: 1 }, { file: 'auth.spec.ts', line: 1_000_001 }]) {
    assert.equal(authJUnit(['failed'], [location]).includes(' file='), false)
  }
  assert.throws(() => validateAuthJUnit(Buffer.from(report.replace('auth.spec.ts', encoded))))
  assert.throws(() => validateAuthJUnit(Buffer.from(report.replace('line="123"', `line="${encoded}"`))))
})

test('reporter never serializes private names, errors, stdout, annotations or paths', () => {
  const reporter = new SafeAuthReporter()
  const privateObject = new Proxy({}, { get() { throw new Error('Private metadata must not be read') } })
  reporter.onBegin(privateObject, { allTests: () => [privateObject, privateObject, privateObject] })
  const testMetadata = { location: null, title: privateObject, annotations: privateObject }
  reporter.onTestEnd(testMetadata, { status: 'passed', errors: [privateObject], stdout: [encoded], attachments: [] })
  reporter.onTestEnd(testMetadata, { status: 'timedOut', error: { stack: encoded, message: privateObject }, stderr: [encoded], attachments: [] })
  reporter.onTestEnd(testMetadata, { status: 'skipped', annotations: [privateObject], attachments: [] })
  const xml = reporter.report({ status: 'failed', error: privateObject })
  assert.deepEqual(validateAuthJUnit(Buffer.from(xml)), { tests: 3, failures: 1, skipped: 1 })
  assert.equal(xml.includes(encoded), false)
  assert.equal(reporter.printsToStdio(), true)
})

test('global errors, attachments and interruptions remain visible as fixed failure indicators', () => {
  for (const reason of ['global', 'attachment', 'interrupted']) {
    const reporter = new SafeAuthReporter()
    reporter.onBegin({}, { allTests: () => [null, null] })
    reporter.onTestEnd({}, { status: 'passed', attachments: reason === 'attachment' ? [{ body: encoded }] : [] })
    if (reason === 'global') reporter.onError({ message: encoded })
    const xml = reporter.report({ status: reason === 'interrupted' ? 'interrupted' : 'passed' })
    assert.deepEqual(validateAuthJUnit(Buffer.from(xml)), { tests: 3, failures: 1, skipped: 1 })
    assert.equal(xml.includes(encoded), false)
  }
})

test('structural report allowlist rejects encoded, binary, compressed and rich diagnostics', () => {
  const bytes = Buffer.from(safe())
  const malicious = [
    Buffer.from(safe().replace('<failure/>', `<failure message="${encoded}"/>`)),
    Buffer.from(safe().replace('<failure/>', `<failure><![CDATA[${encoded}]]></failure>`)),
    Buffer.from(safe().replace('<failure/>', `<failure>&#111;culyr_claim_v1_fixture</failure>`)),
    Buffer.from(safe().replace('</testsuite>', `<system-out>${encoded}</system-out></testsuite>`)),
    Buffer.from(safe().replace('</testsuite>', `<properties><property name="image" value="data:image/png;base64,${encoded}"/></properties></testsuite>`)),
    Buffer.from(safe().replace('case-1', encoded)),
    Buffer.from(safe().replace('tests="3"', 'tests="4"')),
    Buffer.from(safe().replace('failures="1"', 'failures="0"')),
    Buffer.from(safe().replace('skipped="1"', 'skipped="0"')),
    Buffer.from(safe().replace('case-2', 'case-1')),
    Buffer.from(safe().replace('</testsuite>', `<!-- ${encoded} --></testsuite>`)),
    Buffer.from(`<!DOCTYPE testsuite [<!ENTITY x SYSTEM "file:///private">]>${safe()}`),
    Buffer.from(`<html><script type="application/zip">${gzipSync(encoded).toString('base64')}</script></html>`),
    Buffer.concat([bytes, Buffer.from([0, 255])]),
    Buffer.from(bytes.toString('base64')), gzipSync(bytes), deflateSync(bytes), brotliCompressSync(bytes),
    Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    Buffer.alloc(4_000_001),
  ]
  for (const value of malicious) assert.throws(() => validateAuthJUnit(value), /Auth artifacts/)
  assert.throws(() => validateAuthJUnit(bytes, ['studio-auth']), /Auth artifacts/)
})

test('capture preflight rejects explicit screenshot, snapshot, tracing, video and attachment calls', () => {
  for (const source of [
    'await page.screenshot({})', 'await page.pdf({})', 'await locator["screenshot"]({})', 'await expect(page).toHaveScreenshot()',
    'await context.tracing.start()', 'browser.newContext({ recordVideo: {} })', 'await info.attach("image", {})',
    'result.attachments.push(encoded)',
  ]) assert.throws(() => assertNoAuthCaptures(source), /must not capture/)
  assert.doesNotThrow(() => assertNoAuthCaptures('await expect(page.getByRole("img")).toBeVisible()'))
})

async function artifactFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'oculyr-safe-artifacts-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'test-results/studio-auth'), { recursive: true })
  await writeFile(join(directory, 'test-results/studio-auth.xml'), safe())
  return directory
}

test('preloaded filesystem guard rejects private artifact persistence before any file is created', async t => {
  const directory = await artifactFixture(t)
  const module = new URL('./secret-redaction.mjs', import.meta.url).href
  const script = `
    import assert from 'node:assert/strict'
    import fs from 'node:fs'
    import { writeFile } from 'node:fs/promises'
    import { installAuthArtifactGuard, authJUnit } from ${JSON.stringify(module)}
    const directory = ${JSON.stringify(directory)}
    const output = directory + '/test-results/studio-auth/'
    const syntheticPrivate = 'synthetic-private-content'
    installAuthArtifactGuard(directory)
    for (const [method, args] of [
      ['writeFile', [output + 'error-context.md', syntheticPrivate]],
      ['appendFile', [output + 'encoded.txt', syntheticPrivate]],
      ['open', [output + 'qr.png', 'w']],
      ['copyFile', [directory + '/test-results/studio-auth.xml', output + 'copy.xml']],
      ['cp', [directory + '/test-results/studio-auth.xml', output + 'copy.xml']],
      ['rename', [directory + '/test-results/studio-auth.xml', output + 'moved.xml']],
      ['link', [directory + '/test-results/studio-auth.xml', output + 'linked.xml']],
      ['symlink', [directory + '/test-results/studio-auth.xml', output + 'linked.xml']],
      ['writeFile', [directory + '/test-results/studio-auth.xml', syntheticPrivate]],
      ['writeFile', [output + '.last-run.json', JSON.stringify({ status: 'failed', failedTests: [syntheticPrivate] })]],
    ]) await assert.rejects(async () => fs.promises[method](...args))
    for (const [method, args] of [
      ['writeFileSync', [output + 'error-context.md', syntheticPrivate]],
      ['appendFileSync', [output + 'encoded.txt', syntheticPrivate]],
      ['openSync', [output + 'qr.png', 'w']],
      ['createWriteStream', [output + 'trace.zip']],
    ]) assert.throws(() => fs[method](...args))
    await assert.rejects(async () => writeFile(output + 'named-esm-import.md', syntheticPrivate))
    assert.deepEqual(fs.readdirSync(output), [])
    await writeFile(directory + '/test-results/studio-auth.xml', authJUnit(['passed']))
    await writeFile(output + '.last-run.json', JSON.stringify({ status: 'passed', failedTests: [] }))
    const descriptor = await fs.promises.open(directory + '/test-results/studio-auth.xml', 'r')
    await descriptor.close()
    await writeFile(directory + '/approved-download.json', '{}')
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', script], { encoding: 'utf8' })
  assert.equal(result.status, 0, 'The isolated artifact persistence guard regression failed.')
  await scanAuthReports(directory)
  assert.deepEqual(validateAuthJUnit(await readFile(join(directory, 'test-results/studio-auth.xml'))),
    { tests: 1, failures: 0, skipped: 0 })
})

test('artifact scan accepts only safe XML and removes validated Playwright bookkeeping', async t => {
  const directory = await artifactFixture(t)
  await writeFile(join(directory, 'test-results/studio-auth/.last-run.json'),
    JSON.stringify({ status: 'failed', failedTests: ['a'.repeat(20) + '-' + 'b'.repeat(20)] }))
  await scanAuthReports(directory)
  assert.equal(await readFile(join(directory, 'test-results/studio-auth.xml'), 'utf8'), safe())
  assert.deepEqual(await readdir(join(directory, 'test-results/studio-auth')), [])
  // CI independently repeats the scan after the wrapper, including failed runs.
  await scanAuthReports(directory)
})

test('unexpected artifacts fail closed and delete every protected report', async t => {
  for (const kind of ['png', 'zip', 'html', 'encoded', 'directory', 'symlink', 'metadata', 'duplicate-metadata', 'missing', 'compressed-xml']) {
    await t.test(kind, async t => {
      const directory = await artifactFixture(t)
      const output = join(directory, 'test-results/studio-auth')
      if (kind === 'png') await writeFile(join(output, 'qr.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      if (kind === 'zip') await writeFile(join(output, 'trace.zip'), gzipSync(encoded))
      if (kind === 'encoded') await writeFile(join(output, 'unexpected.txt'), encoded)
      if (kind === 'html') {
        await mkdir(join(directory, 'playwright-report/studio-auth'), { recursive: true })
        await writeFile(join(directory, 'playwright-report/studio-auth/index.html'), encoded)
      }
      if (kind === 'directory') await mkdir(join(output, 'unexpected'))
      if (kind === 'symlink') await symlink(join(directory, 'test-results/studio-auth.xml'), join(output, '.last-run.json'))
      if (kind === 'metadata') await writeFile(join(output, '.last-run.json'), JSON.stringify({ status: 'failed', failedTests: [encoded] }))
      if (kind === 'duplicate-metadata') await writeFile(join(output, '.last-run.json'),
        `{"status":"${encoded}","status":"passed","failedTests":[]}`)
      if (kind === 'missing') await rm(join(directory, 'test-results/studio-auth.xml'))
      if (kind === 'compressed-xml') await writeFile(join(directory, 'test-results/studio-auth.xml'), gzipSync(safe()))
      await assert.rejects(scanAuthReports(directory), /Auth artifacts/)
      await assert.rejects(readFile(join(directory, 'test-results/studio-auth.xml')), { code: 'ENOENT' })
      await assert.rejects(readdir(output), { code: 'ENOENT' })
    })
  }
})
