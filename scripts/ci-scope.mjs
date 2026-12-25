import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const apps = ['studio', 'live', 'website']

export function selectScope(paths) {
  const selected = new Set()
  for (const path of paths) {
    const app = apps.find(name => path.startsWith(`apps/${name}/`))
    if (!app) return 'full'
    selected.add(app)
  }
  return selected.size ? apps.filter(name => selected.has(name)).join(',') : 'full'
}

export function eventScope(event, payload, sha, git = execFileSync) {
  const pr = event === 'pull_request'
  if (!pr && event !== 'push') return 'full'
  const created = !pr && payload.created === true && /^refs\/heads\//.test(payload.ref) &&
    payload.ref !== 'refs/heads/main' && payload.repository?.default_branch === 'main'
  const base = pr ? payload.pull_request?.base?.sha : payload.before
  const head = pr ? payload.pull_request?.head?.sha : sha
  const valid = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) && !/^0+$/.test(value)
  if (!valid(head) || (!created && !valid(base))) return 'full'
  try {
    // Compare the entire push or the PR since its merge base. A move must
    // select both its old and new paths, even when only the name changed.
    const range = created ? 'refs/remotes/origin/main...' + head : base + (pr ? '...' : '..') + head
    const names = git('git', ['diff', '--no-renames', '--name-only', '-z', range, '--'],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    return selectScope(names.split('\0').filter(Boolean))
  } catch {
    console.warn('Change range unavailable. Running the full pipeline.')
    return 'full'
  }
}

export function outputs(scope) {
  const full = scope === 'full'
  const selected = full ? apps : scope.split(',')
  const clients = selected.filter(name => name !== 'website')
  return {
    full, studio: selected.includes('studio'), live: selected.includes('live'),
    website: selected.includes('website'), clients: JSON.stringify(clients),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  const scope = eventScope(env.GITHUB_EVENT_NAME, JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')), env.GITHUB_SHA)
  console.log('Pipeline scope:', scope)
  for (const [name, value] of Object.entries(outputs(scope))) appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`)
}
