import { createClient } from '@supabase/supabase-js'
import { GlassesAccountClient, GlassesClient } from '../../../packages/api-client/dist/index.js'

const base = 'http://127.0.0.1:55321'
const publicKey = Deno.env.get('OCULYR_CONNECT_PUBLIC_KEY')!
const serviceKey = Deno.env.get('OCULYR_CONNECT_SERVICE_KEY')!
const password = Deno.env.get('OCULYR_CONNECT_PASSWORD')!
const origin = 'http://127.0.0.1:4174'
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
function check(value: unknown, message = 'Local glasses assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
const localFetch: typeof fetch = (input, init) => fetch(input, { ...init,
  headers: { ...Object.fromEntries(new Headers(init?.headers)), origin } })
const options = { projectUrl: base, publishableKey: publicKey, allowLocalhost: true, fetch: localFetch }
Deno.test('real glasses linking grants only saved owner library reads and revokes remembered authority', async t => {
  const admin = createClient(base, serviceKey, { auth })
  const users: string[] = []
  const accounts: GlassesAccountClient[] = []
  async function actor() {
    const email = crypto.randomUUID() + '@example.invalid'
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    check(!created.error && created.data.user, 'Local glasses fixture account failed')
    const owner = created.data.user.id; users.push(owner)
    const data = createClient(base, publicKey, { auth })
    const login = await data.auth.signInWithPassword({ email, password })
    check(!login.error && login.data.session)
    const account = new GlassesAccountClient(options, owner, () => login.data.session!.access_token)
    accounts.push(account)
    return { owner, data, account }
  }
  try {
    const a = await actor(); const b = await actor()
    const folder = crypto.randomUUID(); const text = crypto.randomUUID()
    check(!(await a.data.from('folders').insert({ id: folder, owner_id: a.owner, name: 'Synthetic folder' })).error)
    check(!(await a.data.rpc('save_script', { p_id: text, p_expected_version: null,
      p_patch: { title: 'Synthetic saved glasses text', folder_id: folder, text_type: 'song', default_mode: 'bpm', beats_per_cue: 0.5 },
      p_cues: Array.from({ length: 1201 }, (_, position) => ({ id: crypto.randomUUID(), position,
        text: position === 0 ? '😀'.repeat(80) : position === 1 ? '' : 'Synthetic cue', beat_override: null, duration_override_ms: null })) })).error)
    const client = new GlassesClient(options); const pending = await client.start()
    check(/^[A-HJ-NP-Z2-9]{9}$/.test(pending.ticket.code) && /[A-Z]/.test(pending.ticket.code) && /[2-9]/.test(pending.ticket.code))
    const target = await a.account.lookup(pending.ticket.code)
    check((await a.account.approve(target, pending.ticket.code)).state === 'pending')
    check(await b.account.approve(target, pending.ticket.code).then(() => false, () => true), 'Foreign account reclaimed glasses')
    const connection = await pending.exchange()
    await connection.me()
    let remembered: unknown
    connection.remember((value: unknown) => { remembered = value })
    check(!JSON.stringify(connection).includes('oculyr_glasses_v1_'))
    check((await connection.folders()).items.some((item: { id: string }) => item.id === folder))
    check((await connection.texts(null)).items.length === 0)
    check((await connection.texts(folder)).items[0]?.id === text)
    const script = await connection.text(text)
    check(script.ownerId === a.owner && script.cues.length === 1201 && script.cues[1]?.text === ''
      && script.cues[0]?.text === '😀'.repeat(80) && script.presets.bpm.beatsPerCue === 0.5, 'Glasses download changed complete saved text')
    await t.step('versioned hierarchy reads expose only immediate owner children with authoritative parent context', async () => {
      const otherRoot = crypto.randomUUID(); const foreign = crypto.randomUUID()
      check(!(await a.data.from('folders').insert({ id: otherRoot, owner_id: a.owner, name: 'Hierarchy other root' })).error)
      check(!(await b.data.from('folders').insert({ id: foreign, owner_id: b.owner, name: 'Hierarchy foreign root' })).error)
      const levels: string[] = []; let parentId = folder
      for (let depth = 1; depth <= 7; depth++) {
        const id = crypto.randomUUID(); levels.push(id)
        check(!(await a.data.from('folders').insert({ id, owner_id: a.owner, parent_id: parentId, name: `Hierarchy level ${depth}` })).error)
        parentId = id
      }
      const query = (folderId: string | null) => ({ folderId, foldersCursor: null, textsCursor: null })
      const roots = await connection.library()
      check(roots.folder === null && roots.parent === null && roots.folders.items.length === 2
        && roots.folders.items.every((item: { parentId: string | null }) => item.parentId === null) && roots.texts.items.length === 0,
      'Root hierarchy mixed descendants or foreign/unassigned writing')
      const immediate = await connection.library(query(folder))
      check(immediate.folders.items.length === 1 && immediate.folders.items[0]?.id === levels[0]
        && immediate.texts.items.length === 1 && immediate.texts.items[0]?.id === text,
      'Hierarchy read expanded descendants or changed direct text assignments')
      const leaf = await connection.library(query(levels[6]!))
      check(leaf.folder?.id === levels[6] && leaf.parent?.id === levels[5]
        && leaf.folders.items.length === 0 && leaf.texts.items.length === 0, 'Deep empty folder lost context')
      check(await connection.library(query(foreign)).then(() => false,
        (error: unknown) => error instanceof Error && 'kind' in error && error.kind === 'unavailable'),
      'Foreign hierarchy location accepted')
      check(!(await a.data.from('folders').insert(Array.from({ length: 101 }, (_, index) => ({
        id: crypto.randomUUID(), owner_id: a.owner, parent_id: folder, name: `Hierarchy page ${index}`,
      })))).error)
      const first = await connection.library(query(folder))
      check(first.folders.items.length === 100 && first.folders.nextCursor !== null, 'Hierarchy page was not bounded')
      const second = await connection.library({ ...query(folder), foldersCursor: first.folders.nextCursor })
      check(second.folders.items.length === 2 && second.folders.nextCursor === null
        && new Set([...first.folders.items, ...second.folders.items].map(item => item.id)).size === 102,
      'Hierarchy continuation mixed scope or lost rows')
      const moving = await a.data.from('folders').select('updated_at').eq('id', levels[0]!).single()
      check(!moving.error && moving.data)
      check(!(await a.data.rpc('move_folder', { p_id: levels[0], p_expected_updated_at: moving.data.updated_at, p_parent_id: otherRoot })).error)
      check((await connection.library(query(levels[0]!))).parent?.id === otherRoot, 'Hierarchy refresh retained a stale moved parent')
      check(!(await a.data.from('folders').delete().eq('id', levels[6]!)).error)
      check(await connection.library(query(levels[6]!)).then(() => false,
        (error: unknown) => error instanceof Error && 'kind' in error && error.kind === 'unavailable'),
      'Deleted hierarchy location became an empty success')
      let token = ''
      connection.remember((value: { credential: string }) => { token = value.credential })
      for (const patch of [{ version: 2 }, { ownerId: b.owner }, { foldersCursor: 'bad' }, { parentId: foreign }]) {
        const denied = await localFetch(base + '/functions/v1/connect/glasses/library', { method: 'POST',
          headers: { apikey: publicKey, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          body: JSON.stringify({ version: 1, ...query(null), ...patch }) })
        check(denied.status === 400, 'Malformed raw hierarchy query accepted'); await denied.body?.cancel()
      }
      const anonymous = await localFetch(base + '/rest/v1/rpc/glasses_browse', { method: 'POST',
        headers: { apikey: publicKey, 'content-type': 'application/json' }, body: JSON.stringify({ p_hash: null }) })
      check(anonymous.status >= 400, 'Anonymous caller executed hierarchy RPC'); await anonymous.body?.cancel()
      check((await connection.text(text)).cues.length === 1201, 'Hierarchy browsing changed complete snapshot download')
    })
    await t.step('saved-title search is bounded, literal, folder-aware and never returns writing', async () => {
      const foreignFolder = crypto.randomUUID()
      check(!(await b.data.from('folders').insert({ id: foreignFolder, owner_id: b.owner, name: 'Foreign search folder' })).error)
      const title = 'Search sample %_\\ 😀'
      const make = async (data: typeof a.data, folderId: string | null, textType: string) => {
        const created = await data.rpc('save_script', { p_id: crypto.randomUUID(), p_expected_version: null,
          p_patch: { title, description: 'SearchHiddenDescription', folder_id: folderId, text_type: textType, default_mode: 'manual' },
          p_cues: [{ id: crypto.randomUUID(), position: 0, text: 'SearchHiddenCue', beat_override: null, duration_override_ms: null }] })
        check(!created.error, 'Local search fixture save failed')
      }
      for (let index = 0; index < 8; index++) await make(a.data, index % 2 ? folder : null, index % 2 ? 'song' : 'speech')
      await make(b.data, foreignFolder, 'speech')
      const first = await connection.search({ query: 'SEARCH SAMPLE' })
      check(first.items.length === 5 && first.nextCursor !== null, 'Search first page was not bounded')
      const second = await connection.search({ query: 'SEARCH SAMPLE', cursor: first.nextCursor })
      check(second.items.length === 3 && second.nextCursor === null, 'Search continuation lost owner matches')
      const results = [...first.items, ...second.items]
      check(new Set(results.map(item => item.id)).size === 8, 'Search duplicated or mixed owner results')
      check(results.every(item => item.title === title && Object.keys(item).sort().join(',') === 'folderId,folderName,id,textType,title'),
        'Search exposed more than candidate metadata')
      check(results.filter(item => item.folderId === folder && item.folderName === 'Synthetic folder').length === 4,
        'Search folder context changed')
      check((await connection.search({ query: '%_\\ 😀', textType: 'song', folderId: folder })).items.length === 4)
      check((await connection.search({ query: 'Search sample', unfoldered: true })).items.length === 4)
      check((await connection.search({ query: 'SearchHiddenDescription' })).items.length === 0, 'Search inspected descriptions')
      check((await connection.search({ query: 'SearchHiddenCue' })).items.length === 0, 'Search inspected cues')
      check(await connection.search({ query: 'Search', folderId: foreignFolder }).then(() => false,
        (error: unknown) => error instanceof Error && 'kind' in error && error.kind === 'unavailable'),
        'Foreign folder was accepted')
      let token = ''
      connection.remember((value: { credential: string }) => { token = value.credential })
      for (const patch of [{ query: '\t' }, { query: '\ud800' }, { query: '😀'.repeat(201) },
        { ownerId: b.owner }, { limit: 100 }, { unfoldered: true, folderId: folder }]) {
        const response = await localFetch(base + '/functions/v1/connect/glasses/search', { method: 'POST',
          headers: { apikey: publicKey, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
          body: JSON.stringify({ query: 'Search', textType: null, folderId: null, unfoldered: false, cursor: null, ...patch }) })
        check(response.status === 400, 'Malformed raw search accepted'); await response.body?.cancel()
      }
      const anonymous = await localFetch(base + '/rest/v1/rpc/glasses_search', { method: 'POST',
        headers: { apikey: publicKey, 'content-type': 'application/json' }, body: JSON.stringify({ p_hash: null, p_query: 'Search' }) })
      check(anonymous.status >= 400, 'Anonymous caller executed service-only search'); await anonymous.body?.cancel()
    })
    await t.step('remembered connection revalidates identity and account management is isolated', async () => {
      const restored = client.restore(remembered)
      check((await restored.me()).ownerId === a.owner)
      check((await restored.text(text)).cues.length === 1201)
      const devices = await a.account.devices()
      const selected = devices.items.find((item: { state: string }) => item.state === 'connected')
      check(selected)
      check(await b.account.revoke(selected.id).then(() => false, () => true), 'Foreign account revoked glasses')
      check((await a.account.rename(selected.id, 'Renamed glasses')).name === 'Renamed glasses')
      check((await a.account.request(target.id)).id === selected.id)
      check((await a.account.revoke(selected.id)).state === 'revoked')
      check(await connection.library().then(() => false, () => true), 'Revoked connection browsed hierarchy metadata')
      check(await restored.me().then(() => false, () => true), 'Revoked remembered credential restored')
      check(await connection.search({ query: 'Search' }).then(() => false, () => true), 'Revoked connection searched saved titles')
      check(await connection.text(text).then(() => false, () => true), 'Revoked connection read saved writing')
      check(script.cues.length === 1201, 'Revocation falsely recalled an independent downloaded snapshot')
      restored.close()
    })
    await t.step('read-only glasses authority cannot access legacy writes, account JWT routes or receiver downloads', async () => {
      const fresh = await client.start(); const candidate = await a.account.lookup(fresh.ticket.code)
      await a.account.approve(candidate, fresh.ticket.code)
      const linked = await fresh.exchange(); await linked.me()
      let token = ''
      linked.remember((value: { credential: string }) => { token = value.credential })
      for (const path of ['/device', `/scripts/${text}/defaults`, '/handoffs/' + target.id + '/consume']) {
        const response = await localFetch(base + '/functions/v1/connect' + path, { method: path === '/device' ? 'GET' : 'POST',
          headers: { apikey: publicKey, authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: path === '/device' ? undefined : '{}' })
        check(response.status >= 400, 'Glasses credential crossed protocol boundary'); await response.body?.cancel()
      }
      check((await linked.disconnect()).state === 'revoked')
      check(await linked.me().then(() => false, () => true))
    })
    await t.step('lost exchange is not replayed and an unknown approved connection remains owner revocable', async () => {
      let exchanges = 0
      const lossy = new GlassesClient({ ...options, fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await localFetch(input, init)
        if (String(input).endsWith('/exchange')) { exchanges++; await response.body?.cancel(); throw new Error('Synthetic lost exchange') }
        return response
      } })
      const attempt = await lossy.start(); const candidate = await a.account.lookup(attempt.ticket.code)
      await a.account.approve(candidate, attempt.ticket.code)
      check(await attempt.exchange().then(() => false, () => true))
      check(await attempt.exchange().then(() => false, () => true) && exchanges === 1)
      const status = await a.account.request(candidate.id)
      check(status.state === 'connected')
      check((await a.account.revoke(status.id)).state === 'revoked')
      attempt.close()
    })
    connection.close()
  } finally {
    accounts.forEach(account => account.close())
    for (const id of users) check(!(await admin.auth.admin.deleteUser(id)).error, 'Local glasses fixture cleanup failed')
  }
})
