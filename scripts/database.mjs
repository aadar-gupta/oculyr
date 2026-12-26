import { spawn } from 'node:child_process'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { verifyHostPort } from './database-network.mjs'
import { databaseLock } from './database-lock.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const action = process.argv[2]
const development = ['dev-start', 'dev-stop'].includes(action)
const localRoot = fileURLToPath(new URL(development ? '../.oculyr-dev/' : '../test-results/database-local/', import.meta.url))
const config = JSON.parse(await readFile(new URL('../supabase/config.json', import.meta.url), 'utf8'))
if (config.project_id !== 'oculyr-local' || config.db.port !== 55322 || config.api.port !== 55321) {
  throw new Error('Refusing database operations: local project identity/ports changed.')
}
// No caller-provided URL, flags, remote tokens or private environment files are consumed.
if (process.argv.length !== 3 || !['dev-start', 'dev-stop', 'start', 'stop', 'reset', 'test', 'lint', 'check', 'verify'].includes(action)) {
  throw new Error('Expected exactly one local action: start, stop, reset, test, lint, check or verify.')
}
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'CI', 'OCULYR_DB_LOCK_TOKEN']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]))
env.NO_COLOR = '1'
if (development) {
  config.project_id = 'oculyr-dev'
  config.api.port = 55421
  config.db.port = 55422
  config.db.shadow_port = 55420
  config.edge_runtime.inspector_port = 55423
  config.local_smtp.port = 55424
  config.auth.site_url = 'http://localhost:5173'
  config.auth.additional_redirect_urls = ['http://localhost:5173/auth/callback', 'http://127.0.0.1:5173/auth/callback']
}
const project = config.project_id
const network = project + '-loopback'

async function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { env, stdio: ['ignore','pipe','pipe'] })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', () => {})
    child.on('error', reject)
    child.on('close', code => resolve({ code, output }))
  })
}
async function ensureNetwork() {
  const result = await docker(['network','inspect',network,'--format','{{json .Options}}'])
  if (result.code === 0) {
    if (JSON.parse(result.output)['com.docker.network.bridge.host_binding_ipv4'] !== '127.0.0.1') {
      throw new Error('Refusing a local network without loopback-only port binding.')
    }
  } else {
    const created = await docker(['network','create','--driver','bridge','--opt',
      'com.docker.network.bridge.host_binding_ipv4=127.0.0.1',network])
    if (created.code !== 0) throw new Error('Could not create isolated loopback Docker network.')
  }
}
async function verifyBindings() {
  try {
    const names = ['supabase_db_' + project,'supabase_kong_' + project]
    const requiredPorts = new Set(names)
    if (config.local_smtp.enabled) {
      const running = await docker(['ps','--format','{{.Names}}'])
      const mail = ['supabase_mailpit_' + project,'supabase_inbucket_' + project]
        .find(name => running.output.split('\n').includes(name))
      if (!mail) throw new Error('Local test email container is unavailable.')
      names.push(mail)
      requiredPorts.add(mail)
    }
    if (config.edge_runtime.enabled) names.push('supabase_edge_runtime_' + project)
    for (const name of names) {
      const result = await docker(['inspect',name,'--format','{{json .NetworkSettings.Ports}}'])
      if (result.code !== 0) throw new Error('Local test database/API containers are unavailable.')
      const ports = Object.values(JSON.parse(result.output)).flat().filter(Boolean)
      if (!ports.length && requiredPorts.has(name)) throw new Error('Local test ports are not published.')
      for (const port of new Set(ports.map(binding => Number(binding.HostPort)))) {
        await verifyHostPort(port, ports.filter(binding => Number(binding.HostPort) === port), env)
      }
    }
  } catch (error) {
    await cli(['stop', '--project-id', project], true)
    throw error
  }
}

async function verifyRetentionScheduler() {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = await docker(['exec','supabase_db_' + project,'psql','-X','-U','postgres',
      '-d','postgres','-Atq','-v','ON_ERROR_STOP=1','-c',
      "set statement_timeout='2s'; select public.guest_retention_ready();"])
    if (result.code === 0 && result.output.trim().split('\n').at(-1) === 't') {
      console.log('Verified local scheduled-retention execution and health.')
      return
    }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error('Local scheduled retention is unavailable or unhealthy; required database gate refused.')
}

function redact(text) {
  return text.replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[redacted database URL]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted token]')
    .replace(/^.*(?:password|secret|token|api.key|publishable|service.role|sb_secret|sb_publishable).*$/gim, '[redacted credential line]')
}

async function cli(args, quiet = false) {
  args = [...args, '--workdir', localRoot]
  if (args[0] !== 'stop') args = [...args, '--network-id', network]
  const binary = fileURLToPath(new URL('../node_modules/.bin/supabase', import.meta.url))
  console.log(`Local database: ${args.join(' ')}`)
  const heartbeat = setInterval(() => console.log('Local database command still running…'), 15_000)
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(binary, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
      let output = ''
      child.stdout.on('data', chunk => { output += chunk; if (output.length > 4_000_000) output = output.slice(-2_000_000) })
      child.stderr.on('data', chunk => { output += chunk; if (output.length > 4_000_000) output = output.slice(-2_000_000) })
      child.on('error', reject)
      child.on('close', code => {
        // Startup prints credentials even on success. Never relay or persist its output.
        if (!quiet || code !== 0) console.log(redact(output))
        if (code === 0) resolve()
        else reject(new Error(`Local database command failed (${code})`))
      })
    })
  } finally { clearInterval(heartbeat) }
}

// Hosted `supabase link` caches server image versions in the root .temp folder.
// Local commands use only copied, reviewed sources, never that hosted metadata.
const lock = await databaseLock()
env.OCULYR_DB_LOCK_TOKEN = lock.token
try {
  if (action !== 'verify' && action !== 'dev-stop') {
    await mkdir(`${localRoot}/supabase`, { recursive: true })
    for (const name of ['config.json','migrations','tests']) {
      if (name !== 'config.json') await rm(`${localRoot}/supabase/${name}`, { recursive: true, force: true })
      await cp(`${root}/supabase/${name}`, `${localRoot}/supabase/${name}`, { recursive: true })
    }
    // A running dev container bind-mounts this directory. Replacing it strands the mount.
    if (!development) await rm(`${localRoot}/supabase/functions`, { recursive: true, force: true })
    // Explicit source roster: never stage a developer's function .env or link cache.
    for (const file of ['deno.json','deno.lock','_shared/core.ts','_shared/handler.ts','_shared/handoff.ts','_shared/handoff-code.ts','_shared/offers.ts','_shared/guest.ts','_shared/glasses.ts',
      '_shared/runtime.ts','connect/index.ts','connect-account/index.ts']) {
      await mkdir(`${localRoot}/supabase/functions/${file.slice(0,file.lastIndexOf('/') + 1)}`, { recursive: true })
      await cp(`${root}/supabase/functions/${file}`, `${localRoot}/supabase/functions/${file}`)
    }
  }
  if (action !== 'stop') await ensureNetwork()
  if (action === 'dev-start') {
    await writeFile(localRoot + 'supabase/config.json', JSON.stringify(config))
    const { configureDevelopment, publishDevelopment } = await import('./development.mjs')
    await configureDevelopment(localRoot)
    await cli(['start'], true)
    await verifyBindings()
    await publishDevelopment(root, localRoot, env)
  }
  if (action === 'dev-stop') await cli(['stop', '--project-id', project], true)
  if (action === 'start') { await cli(['start'], true); await verifyBindings() }
  if (action === 'verify') await verifyBindings()
  if (action === 'stop') await cli(['stop', '--project-id', project], true)
  if (action === 'reset') { await verifyBindings(); await cli(['db', 'reset', '--local', '--no-seed', '--yes']) }
  if (action === 'test') { await verifyBindings(); await verifyRetentionScheduler(); await cli(['test', 'db', '--local']) }
  if (action === 'lint') { await verifyBindings(); await cli(['db', 'lint', '--local', '--schema', 'public,private', '--fail-on', 'warning']) }
  if (action === 'check') {
    await cli(['start'], true)
    await verifyBindings()
    await cli(['db', 'reset', '--local', '--no-seed', '--yes'])
    await verifyBindings()
    await cli(['db', 'lint', '--local', '--schema', 'public,private', '--fail-on', 'warning'])
    await verifyRetentionScheduler()
    await cli(['test', 'db', '--local'])
    await import('./database-concurrency.mjs')
    await new Promise((resolve,reject) => {
      const child=spawn(process.execPath,[`${root}/scripts/connect-concurrency.mjs`],{cwd:root,env,stdio:'inherit'})
      child.on('error',reject)
      child.on('close',code=>code===0?resolve():reject(new Error('Connect concurrency regressions failed.')))
    })
  }
} finally { await lock.release() }
