import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import SafeAuthReporter, { assertNoAuthCaptures, authJUnit, hasSecrets, redactSecrets, scanAuthReports, validateAuthJUnit } from './secret-redaction.mjs'
import { assertNoLiveSessionCaptures, liveSessionJUnit, SafeLiveSessionReporter, scanLiveSessionReports, validateLiveSessionJUnit } from './secret-redaction.mjs'

test('QR claim capabilities, device tokens and JWTs are suppressed without printing matched values', () => {
  const fixtures = ['oculyr_claim_v1_' + 'A'.repeat(43), 'oculyr_device_v1_' + 'A'.repeat(43),
    'eyJmaXh0dXJlIjox.e30.signature', 'non-authorizing-private-fixture', 'oculyr_guest_v1_' + 'A'.repeat(43)]
  for (const value of fixtures) {
    const text = JSON.stringify({ fixture: value })
    assert.equal(hasSecrets(text, [fixtures[3]]), true)
    assert.equal(redactSecrets(text, [fixtures[3]]).includes(value), false)
  }
  assert.equal(hasSecrets('oculyr_claim_v1_partial_fixture'), true)
  assert.equal(hasSecrets('oculyr_guest_v1_partial_fixture'), true)
  assert.equal(hasSecrets('oculyr_guest_v1_'), true)
  for (const prefix of ['oculyr_glasses_v1_', 'oculyr_glasses_proof_v1_']) {
    assert.equal(hasSecrets(prefix), true)
    assert.equal(hasSecrets(prefix + 'partial'), true)
    assert.equal(redactSecrets(prefix + 'A'.repeat(43)).includes(prefix), false)
  }
  assert.equal(hasSecrets('oculyr-session:1:public-locator:ABCDEF23'), false)
  assert.equal(hasSecrets('{"state":"ready","version":1}'), false)
  assert.equal(redactSecrets('postgresql://non-authorizing.invalid/database').includes('postgresql:'), false)
})

test('required Live reporter fails closed for empty skipped interrupted or attached execution', () => {
  for (const kind of ['empty', 'skipped', 'interrupted', 'attached']) {
    const reporter = new SafeLiveSessionReporter()
    reporter.onBegin({}, { allTests: () => kind === 'empty' ? [] : [null] })
    if (kind !== 'empty' && kind !== 'interrupted') reporter.onTestEnd({}, {
      status: kind === 'skipped' ? 'skipped' : 'passed', attachments: kind === 'attached' ? [{ body: encoded }] : [],
    })
    const report = reporter.report({ status: kind === 'interrupted' ? 'interrupted' : 'passed' })
    assert.equal(validateLiveSessionJUnit(Buffer.from(report)).failures, 1)
    assert.equal(reporter.runError, true)
    assert.equal(report.includes(encoded), false)
  }
})

test('fixed Live reporter cannot export private metadata or Auth source locations', () => {
  const file = fileURLToPath(new URL('../apps/live/e2e-session/sessions.spec.ts', import.meta.url))
  const reporter = new SafeAuthReporter({ suite: 'live-session' })
  assert.equal(reporter instanceof SafeLiveSessionReporter, true)
  reporter.onBegin({}, { allTests: () => [null, null] })
  reporter.onTestEnd({ location: { file, line: 10 }, title: encoded }, {
    status: 'failed', errors: [{ stack: `Error: ${encoded}\n    at ${file}:42:9` }], attachments: [], stdout: [encoded],
  })
  reporter.onTestEnd({ location: { file: encoded, line: 1 } }, { status: 'passed', attachments: [] })
  const xml = reporter.report({ status: 'failed' })
  assert.deepEqual(validateLiveSessionJUnit(Buffer.from(xml)), { tests: 2, failures: 1, skipped: 0 })
  assert.match(xml, /file="sessions\.spec\.ts" line="42"/)
  assert.equal(xml.includes(encoded), false)
  assert.throws(() => validateAuthJUnit(Buffer.from(xml)))
  assert.throws(() => validateLiveSessionJUnit(Buffer.from(safe())))
  assert.throws(() => new SafeAuthReporter({ suite: encoded }))
  assert.equal(liveSessionJUnit(['failed'], [{ file: 'offers.spec.ts', line: 1 }]).includes(' file='), false)
  assert.throws(() => assertNoLiveSessionCaptures('await page.screenshot()'))
  assert.doesNotThrow(() => assertNoLiveSessionCaptures('await page.getByRole("button").click()'))
})

test('Live XML rejects encoded compressed rich or unexpected diagnostic channels', () => {
  const xml = liveSessionJUnit(['passed', 'failed'])
  for (const bytes of [
    gzipSync(xml), brotliCompressSync(xml), deflateSync(xml), Buffer.from(Buffer.from(xml).toString('base64')),
    Buffer.from(xml.replace('<failure/>', `<failure message="${encoded}"/>`)),
    Buffer.from(xml.replace('</testsuite>', `<system-out>${encoded}</system-out></testsuite>`)),
    Buffer.from(xml.replace('case-1', encoded)),
    Buffer.from(xml.replace('tests="2"', 'tests="3"')),
    Buffer.from(xml.replace('sessions.spec.ts', encoded)),
    Buffer.concat([Buffer.from(xml), Buffer.from([0, 255])]),
  ]) {
    // No location is present in the canonical fixture: the replace is a no-op.
    if (bytes.equals(Buffer.from(xml))) continue
    assert.throws(() => validateLiveSessionJUnit(bytes), /artifacts/)
  }
})

test('Live pre-worker guard prevents implicit context and all rich report writes before persistence', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'oculyr-live-safe-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'test-results/live-session'), { recursive: true })
  const module = new URL('./secret-redaction.mjs', import.meta.url).href
  const code = `
    import assert from 'node:assert/strict'
    import fs from 'node:fs'
    import { writeFile } from 'node:fs/promises'
    import { installLiveSessionArtifactGuard, liveSessionJUnit } from ${JSON.stringify(module)}
    const root = ${JSON.stringify(directory)}
    const output = root + '/test-results/live-session/'
    installLiveSessionArtifactGuard(root)
    for (const [method, args] of [
      ['writeFile', [output + 'error-context.md', 'private']],
      ['open', [output + 'qr.png', 'w']],
      ['appendFile', [output + 'encoded.txt', 'private']],
      ['writeFile', [root + '/test-results/live-session.xml', 'private']],
      ['copyFile', [root + '/source', output + 'copy']],
      ['rename', [root + '/source', output + 'move']],
      ['writeFile', [root + '/playwright-report/live-session/index.html', 'private']],
    ]) await assert.rejects(async () => fs.promises[method](...args))
    assert.throws(() => fs.createWriteStream(output + 'trace.zip'))
    await assert.rejects(async () => writeFile(output + 'named-context.md', 'private'))
    assert.deepEqual(fs.readdirSync(output), [])
    await writeFile(root + '/test-results/live-session.xml', liveSessionJUnit(['failed']))
    await writeFile(output + '.last-run.json', JSON.stringify({ status: 'failed', failedTests: [] }))
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', code], { encoding: 'utf8' })
  assert.equal(child.status, 0, 'Private Live guard subprocess failed.')
  await scanLiveSessionReports(directory)
  assert.deepEqual(await readdir(join(directory, 'test-results/live-session')), [])
  await scanLiveSessionReports(directory)
})

test('Live scanner suppresses every report on unexpected or encoded artifacts', async t => {
  for (const kind of ['encoded', 'compressed', 'html', 'symlink', 'directory', 'metadata', 'missing']) {
    await t.test(kind, async t => {
      const directory = await mkdtemp(join(tmpdir(), 'oculyr-live-scan-'))
      t.after(() => rm(directory, { recursive: true, force: true }))
      const output = join(directory, 'test-results/live-session')
      const xml = join(directory, 'test-results/live-session.xml')
      await mkdir(output, { recursive: true })
      await writeFile(xml, liveSessionJUnit(['failed']))
      if (kind === 'encoded') await writeFile(join(output, 'private.txt'), encoded)
      if (kind === 'compressed') await writeFile(xml, gzipSync(encoded))
      if (kind === 'symlink') await symlink(xml, join(output, '.last-run.json'))
      if (kind === 'directory') await mkdir(join(output, 'failure'))
      if (kind === 'metadata') await writeFile(join(output, '.last-run.json'), JSON.stringify({ status: encoded, failedTests: [] }))
      if (kind === 'missing') await rm(xml)
      if (kind === 'html') {
        await mkdir(join(directory, 'playwright-report/live-session'), { recursive: true })
        await writeFile(join(directory, 'playwright-report/live-session/index.html'), encoded)
      }
      await assert.rejects(scanLiveSessionReports(directory), /artifacts/)
      await assert.rejects(readFile(xml), { code: 'ENOENT' })
      await assert.rejects(readdir(output), { code: 'ENOENT' })
    })
  }
})

test('Live runner refuses targets and flags before services or artifacts', () => {
  const file = fileURLToPath(new URL('./live-session.mjs', import.meta.url))
  for (const extra of ['https://not-a-target.invalid', '--url', '--skip-guards', '--workers=2']) {
    const child = spawnSync(process.execPath, [file, extra], { encoding: 'utf8' })
    assert.notEqual(child.status, 0)
    assert.match(child.stderr, /accept no targets or extra flags/)
    assert.equal(child.stdout, '')
  }
})

test('Live fixed sources and CI require protected metadata-only gate', async () => {
  const source = await readFile(new URL('../apps/live/e2e-session/sessions.spec.ts', import.meta.url), 'utf8')
  assertNoLiveSessionCaptures(source)
  const runner = await readFile(new URL('./live-session.mjs', import.meta.url), 'utf8')
  assert.match(runner, /startLocalConnect\(env\)/)
  assert.match(runner, /OCULYR_LIVE_SESSION_ARTIFACT_GUARD: '1'/)
  assert.match(runner, /NODE_OPTIONS: `--import=/)
  assert.match(runner, /assertNoLiveSessionCaptures\(spec\)/)
  assert.match(runner, /Unexpected protected Live test dependency/)
  assert.doesNotMatch(source, /camera-fixture/)
  const fixture = await readFile(new URL('../apps/live/e2e-session/fixtures.ts', import.meta.url), 'utf8')
  for (const guard of ['page.screenshot = deny', 'page.pdf = deny', 'context.tracing.start = deny', 'info.attach = deny']) {
    assert.ok(fixture.includes(guard))
  }
  const workflow = await readFile(new URL('../.github/workflows/quality-checks.yml', import.meta.url), 'utf8')
  const gate = workflow.split('\n  required_quality_checks:\n')[1]?.split(/\n  \w+:/)[0]
  assert.ok(gate, 'Missing required quality checks')
  assert.match(gate, /needs: \[[^\n]*\blive_sessions\b[^\n]*\]/)
  assert.match(gate, /^ +check\(live === 'true', 'live_browser', 'live_sessions'\)$/m)
  const job = workflow.slice(workflow.indexOf('  live_sessions:'), workflow.indexOf('  connect:'))
  assert.match(job, /if: always\(\)\n        run: node scripts\/secret-redaction\.mjs --scan-live-session-reports/)
  assert.match(job, /path: test-results\/live-session\.xml/)
  assert.doesNotMatch(job, /path: [^\n]*(?:\/$|html|trace|png)/)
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
