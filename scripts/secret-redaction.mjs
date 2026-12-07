import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pattern = () => /oculyr_claim_v1_[A-Za-z0-9_-]+|oculyr_device_v1_[A-Za-z0-9_-]{43}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g

export function hasSecrets(text, values = []) {
  return values.some(value => value && text.includes(value)) || pattern().test(text)
}

const root = fileURLToPath(new URL('../', import.meta.url))
const authPaths = ['test-results/studio-auth', 'test-results/studio-auth.xml', 'playwright-report/studio-auth']
const reportLimit = 4_000_000
const unsafeReport = () => new Error('Unsafe or missing Auth artifacts; reports suppressed.')

function validateLastRun(bytes) {
  if ((typeof bytes !== 'string' && !Buffer.isBuffer(bytes)) || Buffer.byteLength(bytes) > reportLimit) throw unsafeReport()
  const text = bytes.toString()
  const metadata = JSON.parse(text)
  if (!metadata || Object.keys(metadata).sort().join(',') !== 'failedTests,status'
    || !['passed', 'failed', 'interrupted', 'timedout'].includes(metadata.status)
    || !Array.isArray(metadata.failedTests)
    || metadata.failedTests.some(id => typeof id !== 'string' || !/^[a-f0-9]{20}-[a-f0-9]{20}$/.test(id))) throw unsafeReport()
  if (text !== JSON.stringify(metadata) && text !== JSON.stringify(metadata, null, 2)) throw unsafeReport()
}

// Playwright writes error-context.md (including error messages and page
// snapshots) even with every capture option off. preserveOutput only removes
// it afterward. Install before runner/worker startup, not in a reporter callback.
// Deny writes before touching disk; never inspect/log rejected private bytes.
export function installAuthArtifactGuard(directory = root) {
  const output = resolve(directory, authPaths[0])
  const junit = resolve(directory, authPaths[1])
  const html = resolve(directory, authPaths[2])
  const protectedPath = value => {
    if (typeof value === 'number') return null
    const path = resolve(value instanceof URL ? fileURLToPath(value) : Buffer.isBuffer(value) ? value.toString() : value)
    return path === junit || path === output || path.startsWith(`${output}/`) || path === html || path.startsWith(`${html}/`) ? path : null
  }
  const check = (path, method, data) => {
    const target = protectedPath(path)
    if (!target) return
    if (method === 'writeFile' || method === 'writeFileSync') {
      if (target === junit) { validateAuthJUnit(Buffer.isBuffer(data) ? data : Buffer.from(data)); return }
      if (target === `${output}/.last-run.json`) { validateLastRun(data); return }
    }
    throw new Error('Protected Auth artifact write blocked.')
  }
  for (const target of [fs, fs.promises]) {
    for (const method of ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream',
      'open', 'openSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync', 'rename', 'renameSync',
      'link', 'linkSync', 'symlink', 'symlinkSync', 'truncate', 'truncateSync']) {
      if (typeof target[method] !== 'function') continue
      const original = target[method]
      target[method] = function (...args) {
        const open = method === 'open' || method === 'openSync'
        const flags = args[1] ?? 'r'
        const readOnly = open && (typeof flags === 'number'
          ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)) === 0
          : flags === 'r' || flags === 'rs')
        const destination = /^(copyFile|cp|rename|link|symlink)/.test(method) ? args[1] : args[0]
        if (!readOnly) check(destination, method, args[1])
        return Reflect.apply(original, this, args)
      }
    }
  }
  // Keep named ESM fs/fs-promises imports behind the same guard.
  syncBuiltinESMExports()
}

// Deliberately do not accept test names, errors, arbitrary paths, timestamps, stdout, steps,
// annotations, attachments or other test-controlled strings, even XML-escaped.
const sourceFiles = ['auth.spec.ts', 'handoff.spec.ts', 'offers.spec.ts']
function safeLocation(location) {
  if (!location || !sourceFiles.includes(location.file) || !Number.isSafeInteger(location.line)
    || location.line < 1 || location.line > 1_000_000) return null
  return { file: location.file, line: location.line }
}

function assertionLocation(result) {
  const errors = Array.isArray(result.errors) ? result.errors : result.error ? [result.error] : []
  const prefix = resolve(root, 'apps/studio/e2e-auth') + '/'
  for (const error of errors) {
    if (typeof error?.stack !== 'string') continue
    for (const frame of error.stack.split('\n')) {
      if (!/^\s+at /.test(frame)) continue
      const start = frame.lastIndexOf(prefix)
      if (start === -1) continue
      const match = /^(auth\.spec\.ts|handoff\.spec\.ts|offers\.spec\.ts):([1-9]\d{0,6}):[1-9]\d{0,6}\)?$/.exec(frame.slice(start + prefix.length))
      const location = match ? safeLocation({ file: match[1], line: Number(match[2]) }) : null
      if (location) return location
    }
  }
  return null
}

export function authJUnit(statuses, locations = []) {
  if (!Array.isArray(statuses) || statuses.length === 0 || statuses.length > 100_000
    || statuses.some(status => !['passed', 'failed', 'skipped'].includes(status))) throw unsafeReport()
  const failures = statuses.filter(status => status === 'failed').length
  const skipped = statuses.filter(status => status === 'skipped').length
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<testsuite name="studio-auth" tests="${statuses.length}" failures="${failures}" skipped="${skipped}">\n`
    + statuses.map((status, index) => {
      const location = safeLocation(locations[index])
      return `<testcase name="case-${index + 1}" classname="studio-auth"`
        + (location ? ` file="${location.file}" line="${location.line}"` : '') + '>'
        + (status === 'failed' ? '<failure/>' : status === 'skipped' ? '<skipped/>' : '') + '</testcase>\n'
    }).join('')
    + '</testsuite>\n'
}

export function validateAuthJUnit(bytes, values = []) {
  if (!Buffer.isBuffer(bytes) || bytes.length > reportLimit) throw unsafeReport()
  const text = bytes.toString('utf8')
  if (hasSecrets(text, values)) throw unsafeReport()
  // Canonical regeneration is the structural allowlist: no entities, comments,
  // CDATA, binary, compression, extra attributes/elements or free-form text.
  const header = /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<testsuite name="studio-auth" tests="\d+" failures="\d+" skipped="\d+">\n/.exec(text)
  if (!header) throw unsafeReport()
  let offset = header[0].length
  const statuses = []
  const locations = []
  const entry = /<testcase name="case-\d+" classname="studio-auth"(?: file="(auth\.spec\.ts|handoff\.spec\.ts|offers\.spec\.ts)" line="([1-9]\d{0,6})")?>(<failure\/>|<skipped\/>)?<\/testcase>\n/y
  while (offset < text.length) {
    entry.lastIndex = offset
    const match = entry.exec(text)
    if (!match) break
    locations.push(match[1] ? { file: match[1], line: Number(match[2]) } : null)
    statuses.push(match[3] === '<failure/>' ? 'failed' : match[3] === '<skipped/>' ? 'skipped' : 'passed')
    offset = entry.lastIndex
  }
  const canonical = Buffer.from(authJUnit(statuses, locations))
  if (!canonical.equals(bytes)) throw unsafeReport()
  return { tests: statuses.length, failures: statuses.filter(status => status === 'failed').length,
    skipped: statuses.filter(status => status === 'skipped').length }
}

export function assertNoAuthCaptures(source) {
  // Config's "off" only disables automatic capture, not explicit API calls.
  // Fail before launching browsers; fixtures should also deny capture at runtime.
  if (/\bscreenshot\b|\bpdf\b|\btoHaveScreenshot\b|\btracing\b|\brecordVideo\b|\battachments\b|\battach\s*\(/.test(source)) {
    throw new Error('Protected Auth tests must not capture screenshots, video, traces or attachments.')
  }
}

export async function clearAuthReports(directory = root) {
  for (const path of authPaths) await rm(resolve(directory, path), { recursive: true, force: true })
}

export async function scanAuthReports(directory = root, values = []) {
  try {
    for (const path of authPaths) {
      const absolute = resolve(directory, path)
      const stat = await lstat(absolute).catch(error => {
        if (error.code === 'ENOENT' && path !== 'test-results/studio-auth.xml') return null
        throw error
      })
      if (!stat) continue
      if (stat.isSymbolicLink()) throw unsafeReport()
      if (path === 'test-results/studio-auth.xml') {
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > reportLimit) throw unsafeReport()
        validateAuthJUnit(await readFile(absolute), values)
      } else if (path === 'playwright-report/studio-auth') {
        // HTML reports can embed compressed/encoded private content.
        throw unsafeReport()
      } else {
        if (!stat.isDirectory()) throw unsafeReport()
        for (const entry of await readdir(absolute, { withFileTypes: true })) {
          // Playwright's sole implicit file contains status + opaque test IDs.
          // It is never uploaded. No test output subdirectories are allowed.
          if (entry.name !== '.last-run.json' || !entry.isFile()) throw unsafeReport()
          const metadataPath = resolve(absolute, entry.name)
          const metadataStat = await lstat(metadataPath)
          if (metadataStat.isSymbolicLink() || metadataStat.nlink !== 1 || metadataStat.size > reportLimit) throw unsafeReport()
          validateLastRun(await readFile(metadataPath))
          await rm(metadataPath)
        }
      }
    }
  } catch {
    await clearAuthReports(directory)
    throw unsafeReport()
  }
}

// Playwright reporter entrypoint. Only fixed labels, counters and pass/fail/
// skipped indicators ever leave memory. Never serialize a Playwright object.
export default class SafeAuthReporter {
  statuses = []
  locations = []
  planned = 0
  runError = false
  printsToStdio() { return true }
  onBegin(_config, suite) { this.planned = suite.allTests().length }
  onError() { this.runError = true }
  onTestEnd(test, result) {
    this.statuses.push(result.status === 'passed' ? 'passed' : result.status === 'skipped' ? 'skipped' : 'failed')
    const location = test.location
    const prefix = resolve(root, 'apps/studio/e2e-auth') + '/'
    const declaration = location?.file?.startsWith(prefix)
      ? safeLocation({ file: location.file.slice(prefix.length), line: location.line }) : null
    this.locations.push(result.status !== 'passed' && result.status !== 'skipped'
      ? assertionLocation(result) ?? declaration : declaration)
    if (result.attachments?.length) this.runError = true
  }
  report(result) {
    while (this.statuses.length < this.planned) this.statuses.push('skipped')
    if (this.runError || (result.status !== 'passed' && !this.statuses.includes('failed'))) this.statuses.push('failed')
    return authJUnit(this.statuses, this.locations)
  }
  async onEnd(result) {
    const report = this.report(result)
    await mkdir(resolve(root, 'test-results'), { recursive: true })
    await writeFile(resolve(root, 'test-results/studio-auth.xml'), report, { mode: 0o600 })
    if (this.runError) return { status: 'failed' }
  }
}

if (process.env.OCULYR_AUTH_ARTIFACT_GUARD === '1') installAuthArtifactGuard()

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3 || process.argv[2] !== '--scan-auth-reports') throw new Error('Unsupported artifact scan command.')
  await scanAuthReports()
}
export function redactSecrets(text, values = []) {
  for (const value of values) if (value) text = text.replaceAll(value, '[redacted]')
  return text.replace(pattern(), '[redacted credential]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[redacted database URL]')
}
