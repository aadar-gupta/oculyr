import type { ConnectOptions } from '@oculyr/api-client'

type ReceiveConfig = { kind: 'configured'; options: ConnectOptions }
  | { kind: 'unconfigured' | 'invalid'; message: string }

function publicKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]{10,512}$/.test(key)) return true
  if (key.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return false
  try {
    const [header, body] = key.split('.')
    const decode = (part: string) => JSON.parse(atob(part.replaceAll('-', '+').replaceAll('_', '/'))) as Record<string, unknown>
    const metadata = decode(header!)
    return metadata.alg === 'HS256' && decode(body!).role === 'anon'
  } catch { return false }
}

/** Public build configuration only; does not create an Auth or network client. */
export function receiveConfig(env: {
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
}): ReceiveConfig {
  const rawUrl = env.VITE_SUPABASE_URL?.trim() ?? ''
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  if (!rawUrl && !key) return { kind: 'unconfigured', message: 'Receiving is not configured in this build.' }
  try {
    // Reject parser normalization (backslashes, encoded paths, dot paths and empty delimiters).
    if (!/^https?:\/\/[^/?#\\@\s]+\/?$/.test(rawUrl)) throw new Error()
    const url = new URL(rawUrl)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
      || (url.protocol !== 'https:' && !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?\/?$/.test(rawUrl))
      || !publicKey(key)) throw new Error()
    return { kind: 'configured', options: {
      projectUrl: url.origin, publishableKey: key, ...(local ? { allowLocalhost: true } : {}),
    } }
  } catch { return { kind: 'invalid', message: 'Receiving configuration is invalid. Contact the app administrator.' } }
}
