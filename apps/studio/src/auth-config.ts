export type CloudConfig = { kind: 'unconfigured' } | { kind: 'invalid'; message: string }
  | { kind: 'configured'; url: string; key: string; storageKey: string }

export function cloudConfig(url: unknown, key: unknown): CloudConfig {
  if (!url && !key) return { kind: 'unconfigured' }
  try {
    if (typeof url !== 'string' || typeof key !== 'string') throw new Error()
    const parsed = new URL(url)
    if (parsed.username || parsed.password || parsed.search || parsed.hash || !['','/'].includes(parsed.pathname)) throw new Error()
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(parsed.hostname))) throw new Error()
    let publishable = /^sb_publishable_[a-zA-Z0-9_-]+$/.test(key)
    if (!publishable && key.split('.').length === 3) {
      const payload = JSON.parse(atob(key.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { role?: unknown }
      publishable = payload.role === 'anon'
    }
    if (!publishable) throw new Error()
    return { kind: 'configured', url: parsed.origin, key, storageKey: `oculyr.studio.auth.${parsed.host}` }
  } catch {
    return { kind: 'invalid', message: 'Cloud configuration is invalid. Use a Supabase project URL and publishable key, never a database password or privileged key.' }
  }
}
export function safeDestination(value: string | null, recovery = false): string {
  if (value === '/library' || value === '/settings') return value
  if (recovery && value === '/auth/update-password') return value
  if (value && /^\/scripts\/[a-f0-9-]{36}$/i.test(value)) return value
  return '/library'
}
