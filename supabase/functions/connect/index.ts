import { runtime } from '../_shared/runtime.ts'

const handler = runtime(false)
Deno.serve(async request => {
  try { return await (await handler)(request) }
  catch { return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }) }
})
