import { eventScope, outputs, selectScope } from './ci-scope.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { validateStudioReleaseConfig } from './studio-release-config.mjs'
import { validateLiveReleaseConfig } from './live-release-config.mjs'

const workflow = readFileSync(new URL('../.github/workflows/quality-checks.yml', import.meta.url), 'utf8')
const job = name => workflow.split(`\n  ${name}:\n`)[1]?.split(/\n  [a-z_]+:\n/)[0]
const build = job('studio_release_build')
const deploy = job('studio_pages_deploy')
const liveBuild = job('live_release_build')
const liveDeploy = job('live_pages_deploy')
const websiteChecks = job('website_checks')
const websiteDeploy = job('website_pages_deploy')
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts
const publicEnv = {
  VITE_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_nonAuthorizingTestFixture',
}
const jwt = role => `${Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url')}.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.fixture`

test('CI scopes five workers to parallel browser suites and keeps private Live sessions serial', () => {
  for (const [name, command] of [
    ['live_browser', 'test:browser:live'], ['studio_browser', 'test:browser:studio'],
    ['studio_auth', 'test:browser:studio:auth'],
  ]) assert.ok(job(name)?.includes(`run: npm run ${command}\n        env:\n          PLAYWRIGHT_WORKERS: '5'\n`))
  assert.equal((workflow.match(/PLAYWRIGHT_WORKERS:/g) ?? []).length, 3)
  assert.doesNotMatch(job('live_sessions'), /PLAYWRIGHT_WORKERS:/)
  const privateConfig = readFileSync(new URL('../apps/live/playwright.session.config.ts', import.meta.url), 'utf8')
  assert.match(privateConfig, /fullyParallel: false, workers: 1/)
})

test('database CI jobs reserve their fixed ports before dependency setup', () => {
  const database = job('database')
  assert.match(database, /steps:\n      - &reserve_supabase_ports\n/)
  const reservation = database.match(/ip_local_reserved_ports=\$\{reserved:\+\$reserved,\}(\d+)-(\d+)/)
  assert.ok(reservation)
  const config = JSON.parse(readFileSync(new URL('../supabase/config.json', import.meta.url), 'utf8'))
  assert.deepEqual([config.db.shadow_port, config.api.port, config.db.port,
    config.edge_runtime.inspector_port, config.local_smtp.port], Array.from(
    { length: Number(reservation[2]) - Number(reservation[1]) + 1 },
    (_, index) => Number(reservation[1]) + index,
  ))
  for (const name of ['studio_auth', 'live_sessions', 'connect']) {
    assert.match(job(name), /steps:\n      - \*reserve_supabase_ports\n/)
  }
  for (const name of ['database', 'studio_auth', 'live_sessions', 'connect']) {
    assert.match(job(name), /id: install_database_tools\n        run: npm ci/)
    assert.match(job(name), /if: always\(\) && steps\.install_database_tools\.outcome == 'success'\n        run: npm run db:stop/)
  }
})

test('production configuration accepts public hosted builds, including legacy anon keys', () => {
  validateStudioReleaseConfig(publicEnv)
  validateStudioReleaseConfig({ ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('anon') })
})

test('production configuration rejects unconfigured, local, placeholder and privileged builds', () => {
  for (const env of [
    {}, { VITE_SUPABASE_URL: publicEnv.VITE_SUPABASE_URL },
    { ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY: '' },
    ...['http://127.0.0.1:55321', 'https://localhost', 'https://example.com',
      'http://abcdefghijklmnopqrst.supabase.co', `${publicEnv.VITE_SUPABASE_URL}:8443`,
      `${publicEnv.VITE_SUPABASE_URL}/path`, `${publicEnv.VITE_SUPABASE_URL}?private=value`,
      `https://user:password@abcdefghijklmnopqrst.supabase.co`].map(VITE_SUPABASE_URL => ({ ...publicEnv, VITE_SUPABASE_URL })),
    ...['sb_secret_fixture', 'database-password', jwt('service_role'), jwt('authenticated'),
      'sb_publishable_YOUR_PUBLIC_KEY', 'sb_publishable_placeholder', 'malformed.jwt.value',
    ].map(VITE_SUPABASE_PUBLISHABLE_KEY => ({ ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY })),
  ]) {
    assert.throws(() => validateStudioReleaseConfig(env), /^Error: Studio release requires/)
  }
})

test('configuration CLI fails closed without reflecting supplied configuration', () => {
  const marker = 'PRIVATE_INPUT_MUST_NOT_APPEAR'
  const result = spawnSync(process.execPath, ['scripts/studio-release-config.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, VITE_SUPABASE_URL: marker, VITE_SUPABASE_PUBLISHABLE_KEY: marker },
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(marker))
})

test('all release jobs require the quality gate and push-to-main, never PR or manual publishing', () => {
  assert.ok(build)
  assert.ok(deploy)
  assert.match(build, /needs: required_quality_checks/)
  assert.match(deploy, /needs: \[required_quality_checks, studio_release_build\]/)
  for (const [app, jobs] of [['studio', [build, deploy]], ['live', [liveBuild, liveDeploy]], ['website', [websiteDeploy]]]) {
    for (const source of jobs) {
      const condition = source.match(/^    if: (.+)$/m)[1]
      const dependency = source === jobs.at(-1) ? (app === 'website' ? 'website_checks' : app + '_release_build') : null
      assert.equal(condition, "github.event_name == 'push' && github.ref == 'refs/heads/main' && !cancelled()" +
        " && needs.required_quality_checks.result == 'success' && needs.required_quality_checks.outputs." + app + " == 'true'" +
        (dependency ? " && needs." + dependency + ".result == 'success'" : ''))
    }
  }
  for (const job of [build, liveBuild, deploy, liveDeploy, websiteDeploy]) {
    assert.doesNotMatch(job, /if: always\(\)|continue-on-error:/)
  }
  assert.match(workflow, /run: npm run test:deployment/)
  assert.doesNotMatch(workflow, /website_only|^    paths:/m)
  assert.match(job('required_quality_checks'), /needs: \[.*website_checks\]/)
  assert.match(job('required_quality_checks'), /check\(website === 'true', 'website_checks'\)/)
})

test('production build is configured, credential-free and has its own same-run artifact', () => {
  assert.match(build, /persist-credentials: false/)
  assert.match(build, /VITE_SUPABASE_URL: \$\{\{ vars\.STUDIO_SUPABASE_URL \}\}/)
  assert.match(build, /VITE_SUPABASE_PUBLISHABLE_KEY: \$\{\{ vars\.STUDIO_SUPABASE_PUBLISHABLE_KEY \}\}/)
  assert.match(build, /node scripts\/studio-release-config\.mjs\n\s+npm run build:studio/)
  assert.doesNotMatch(build, /secrets\.|CLOUDFLARE_API_TOKEN|contents: write/)
  for (const job of [build, deploy]) {
    assert.match(job, /name: studio-pages-release-\$\{\{ github\.sha \}\}/)
  }
  assert.doesNotMatch(deploy, /run-id:|repository:|pattern:|github-token:/)
})

test('publishing is isolated, pinned, serialized and rejects outdated revisions', () => {
  assert.doesNotMatch(deploy, /uses: actions\/checkout|run: npm ci|run: npm run|preCommands:|postCommands:/)
  assert.match(deploy, /group: cloudflare-pages-studio-production\n\s+cancel-in-progress: false/)
  assert.match(workflow, /cancel-in-progress: \$\{\{ github\.event_name != 'push' \|\| github\.ref != 'refs\/heads\/main' \}\}/)
  assert.match(workflow, /group: quality-\$\{\{ github\.workflow \}\}-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}/)
  assert.match(deploy, /data\.object\.sha === context\.sha/)
  assert.match(deploy, /if: steps\.release\.outputs\.current == 'true'/)
  assert.match(deploy, /wranglerVersion: '4\.171\.0'/)
  assert.match(deploy, /workingDirectory: studio-pages/)
  assert.match(deploy, /path: studio-pages\/assets/)
  assert.match(deploy, /node-version: 24/)
  assert.match(deploy, /pages deploy assets --project-name=oculyr-studio --branch=main --commit-hash=\$\{\{ github\.sha \}\}/)
  for (const job of [build, deploy]) {
    for (const [, ref] of job.matchAll(/uses: ([^\s]+)/g)) assert.match(ref, /@[a-f0-9]{40}$/)
  }
  assert.match(workflow, /permissions:\n  contents: read/)
  assert.doesNotMatch(deploy, /pull_request_target|deployments: write|contents: write/)
})

async function runPublishGuard({ current = true, account = 'a'.repeat(32), token = 'non-authorizing-fixture', apiError = false, source = deploy } = {}) {
  const script = source.match(/          script: \|\n([\s\S]*?)      - name: Publish/)[1]
    .replace(/^            /gm, '')
  const result = { outputs: {}, failures: [], notices: [], calls: 0 }
  await runInNewContext(`(async () => { ${script} })()`, {
    process: { env: { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } },
    context: { repo: { owner: 'fixture', repo: 'fixture' }, sha: 'checked-sha' },
    core: {
      setFailed: message => result.failures.push(message),
      setOutput: (key, value) => { result.outputs[key] = value },
      notice: message => result.notices.push(message),
    },
    github: { rest: { git: { getRef: async args => {
      result.calls++
      assert.equal(args.ref, 'heads/main')
      if (apiError) throw new Error('fixture API unavailable')
      return { data: { object: { sha: current ? 'checked-sha' : 'newer-sha' } } }
    } } } },
  })
  return result
}

test('the embedded publish guard permits only the current main revision', async () => {
  const current = await runPublishGuard()
  assert.equal(current.outputs.current, 'true')
  assert.deepEqual(current.failures, [])
  const stale = await runPublishGuard({ current: false })
  assert.equal(stale.outputs.current, 'false')
  assert.equal(stale.notices.length, 1)
})

test('the embedded publish guard fails closed on missing settings or GitHub API failure', async () => {
  for (const config of [{ account: '' }, { account: 'invalid' }, { token: '' }, { token: ' ' }]) {
    const result = await runPublishGuard(config)
    assert.equal(result.failures.length, 1)
    assert.equal(result.calls, 0)
    assert.equal(result.outputs.current, undefined)
  }
  await assert.rejects(runPublishGuard({ apiError: true }), /fixture API unavailable/)
})

test('Live release jobs mirror all Studio gates, credential isolation, pins and stale-SHA restrictions', () => {
  const forLive = source => source.replaceAll('studio', 'live').replaceAll('Studio', 'Live').replaceAll('STUDIO', 'LIVE').trim()
  // The public Meta well-known manifest must survive the Live-only artifact upload.
  assert.equal(liveBuild?.replace('          include-hidden-files: true\n', '').trim(), forLive(build))
  assert.equal(liveDeploy?.trim(), forLive(deploy))
})

test('only public Live dist uploads retain the hidden Meta manifest directory', () => {
  const review = job('production_builds')
  assert.match(review, /path: apps\/\$\{\{ matrix\.app \}\}\/dist\/\n\s+include-hidden-files: \$\{\{ matrix\.app == 'live' \}\}/)
  assert.match(liveBuild, /path: apps\/live\/dist\/\n\s+include-hidden-files: true\n/)
  assert.doesNotMatch(build, /include-hidden-files:/)
  assert.equal((workflow.match(/include-hidden-files:/g) ?? []).length, 2)
  assert.doesNotMatch(liveBuild, /path: (?:\.|\/|~)|secrets\.|CLOUDFLARE_API_TOKEN/)
})

test('Live production configuration accepts hosted public keys and rejects unsafe inputs', () => {
  validateLiveReleaseConfig(publicEnv)
  validateLiveReleaseConfig({ ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY: jwt('anon') })
  for (const env of [
    {}, { VITE_SUPABASE_URL: publicEnv.VITE_SUPABASE_URL },
    { ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY: '' },
    ...['http://127.0.0.1:55321', 'https://localhost', 'https://example.com',
      'http://abcdefghijklmnopqrst.supabase.co', `${publicEnv.VITE_SUPABASE_URL}:8443`,
      `${publicEnv.VITE_SUPABASE_URL}/path`, `${publicEnv.VITE_SUPABASE_URL}?private=value`,
      `${publicEnv.VITE_SUPABASE_URL}/..`, `${publicEnv.VITE_SUPABASE_URL}#`,
      'https://user:password@abcdefghijklmnopqrst.supabase.co',
    ].map(VITE_SUPABASE_URL => ({ ...publicEnv, VITE_SUPABASE_URL })),
    ...['sb_secret_fixture', jwt('service_role'), jwt('authenticated'),
      'sb_publishable_YOUR_PUBLIC_KEY', 'sb_publishable_placeholder', 'malformed.jwt.value',
      `e30.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.fixture`,
    ].map(VITE_SUPABASE_PUBLISHABLE_KEY => ({ ...publicEnv, VITE_SUPABASE_PUBLISHABLE_KEY })),
  ]) assert.throws(() => validateLiveReleaseConfig(env), /^Error: Live release requires/)
})

test('Live configuration CLI fails closed without reflecting input', () => {
  const marker = 'PRIVATE_INPUT_MUST_NOT_APPEAR'
  const result = spawnSync(process.execPath, ['scripts/live-release-config.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, VITE_SUPABASE_URL: marker, VITE_SUPABASE_PUBLISHABLE_KEY: marker },
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(marker))
})

test('Live publish guard permits current main, rejects stale main and fails closed', async () => {
  assert.equal((await runPublishGuard({ source: liveDeploy })).outputs.current, 'true')
  assert.equal((await runPublishGuard({ source: liveDeploy, current: false })).outputs.current, 'false')
  for (const config of [{ account: '' }, { account: 'invalid' }, { token: '' }, { token: ' ' }]) {
    const result = await runPublishGuard({ ...config, source: liveDeploy })
    assert.equal(result.failures.length, 1)
    assert.equal(result.calls, 0)
    assert.equal(result.outputs.current, undefined)
  }
  await assert.rejects(runPublishGuard({ source: liveDeploy, apiError: true }), /fixture API unavailable/)
})

test('Website publishes only the same-run build that passed its browser checks', () => {
  const expected = deploy.replaceAll('studio_release_build', 'website_checks')
    .replaceAll('studio', 'website').replaceAll('Studio', 'Website')
  assert.equal(websiteDeploy.trim(), expected.trim())
  assert.match(websiteChecks, /run: npm run test:browser -w apps\/website[\s\S]*name: website-pages-release-\$\{\{ github\.sha \}\}/)
  assert.match(websiteChecks, /path: apps\/website\/dist\//)
  assert.doesNotMatch(websiteChecks, /secrets\.|CLOUDFLARE_API_TOKEN|include-hidden-files:/)
})

test('local CI requires the complete Website gate used by GitHub Actions', () => {
  const commands = [
    'npm run typecheck -w apps/website', 'npm run lint -w apps/website',
    'npm run test:website', 'npm run build:website', 'npm run test:browser -w apps/website',
  ]
  assert.equal(scripts['check:website'], commands.join(' && '))
  assert.match(scripts.ci, /&& npm run check:website &&/)
  for (const command of commands) assert.ok(websiteChecks.includes(`run: ${command}\n`))
})


test('scope selects the union of app paths, falling back to all for any other path', () => {
  for (const app of ['live', 'studio', 'website']) {
    assert.equal(selectScope([`apps/${app}/a b`, `apps/${app}/src/line\nbreak`]), app)
  }
  assert.equal(selectScope(['apps/website/a', 'apps/live/b']), 'live,website')
  assert.equal(selectScope(['apps/live/a', 'apps/studio/b']), 'studio,live')
  for (const outside of ['apps/studio2/a', 'apps/newApp/a', 'apps/shared', 'apps/live',
    'docs/IMPLEMENTATION.md', '.github/workflows/check.yml', 'supabase/schema.sql', 'package-lock.json']) {
    assert.equal(selectScope(['apps/studio/a', outside]), 'full')
  }
  assert.equal(selectScope([]), 'full')
  assert.equal(eventScope('workflow_dispatch', {}, 'a'.repeat(40)), 'full')
  assert.equal(eventScope('push', { before: '0'.repeat(40) }, 'a'.repeat(40)), 'full')
  assert.equal(eventScope('pull_request', {}, ''), 'full')
  assert.match(job('changes'), /fetch-depth: 0/)
  assert.match(job('production_builds'), /app: \$\{\{ fromJSON\(needs.changes.outputs.clients\) \}\}/)
  assert.match(job('studio_auth'), /OCULYR_STUDIO_ONLY: \$\{\{ needs.changes.outputs.live == 'false' \}\}/)
})

test('required gate checks every selected job and every skip for each possible scope', () => {
  const gate = job('required_quality_checks')
  const script = gate.split('        run: |\n')[1]
  const run = results => runInNewContext(script, { process: { env: { RESULTS: JSON.stringify(results) } } })
  const names = gate.match(/needs: \[([^\]]+)\]/)[1].split(', ')
  const groups = {
    full: ['typecheck', 'lint', 'database', 'connect'],
    clients: ['unit_tests', 'production_builds'],
    studio: ['studio_browser', 'studio_auth'],
    live: ['live_browser', 'live_sessions'],
    website: ['website_checks'],
  }
  assert.deepEqual(names.sort(), ['changes', ...Object.values(groups).flat()].sort())
  for (const [group, checks] of Object.entries(groups)) {
    for (const name of checks) {
      const expected = group === 'clients'
        ? "needs.changes.outputs.studio == 'true' || needs.changes.outputs.live == 'true'"
        : `needs.changes.outputs.${group} == 'true'`
      assert.ok(job(name).includes(`needs: changes\n    if: ${expected}\n`))
    }
  }
  for (const scope of ['full','studio','live','website','studio,live','studio,website','live,website','studio,live,website']) {
    const selected = scope === 'full' ? Object.keys(groups) : scope.split(',')
    const active = new Set(['changes', ...selected.flatMap(group => groups[group])])
    if (scope !== 'website') for (const name of groups.clients) active.add(name)
    const results = Object.fromEntries(names.map(name => [name, { result: active.has(name) ? 'success' : 'skipped' }]))
    results.changes.outputs = Object.fromEntries(Object.entries(outputs(scope)).map(([key, value]) => [key, String(value)]))
    run(results)
    for (const name of names) {
      for (const result of ['failure', 'cancelled', active.has(name) ? 'skipped' : 'success']) {
        assert.throws(() => run({ ...results, [name]: { result } }))
      }
    }
    delete results.changes.outputs.clients
    assert.throws(() => run(results), /Invalid workflow scope/)
  }
})

test('change detection compares push endpoints and PR merge bases without path truncation', () => {
  const before = 'a'.repeat(40)
  const sha = 'b'.repeat(40)
  const diff = (range, names) => (cmd, args) => {
    assert.equal(cmd, 'git')
    assert.deepEqual(args, ['diff', '--no-renames', '--name-only', '-z', range, '--'])
    return names
  }
  assert.equal(eventScope('push', { before }, sha, diff(before + '..' + sha,
    'apps/website/old name\0apps/live/new name\0')), 'live,website')
  const pull_request = { base: { sha: before }, head: { sha } }
  assert.equal(eventScope('pull_request', { pull_request }, 'c'.repeat(40),
    diff(before + '...' + sha, 'apps/studio/a\nfile\0')), 'studio')
  const created = { created: true, before: '0'.repeat(40), ref: 'refs/heads/feature', repository: { default_branch: 'main' } }
  assert.equal(eventScope('push', created, sha,
    diff('refs/remotes/origin/main...' + sha, 'apps/website/index\0')), 'website')
  assert.equal(eventScope('push', { before }, sha, () => { throw new Error('history unavailable') }), 'full')
  assert.equal(selectScope([...Array(500).fill('apps/studio/test'), 'scripts/ci-scope.mjs']), 'full')
})
