import { ConnectError } from './connect-http.js'

export function randomProof() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
export async function proofSecret() {
  const proof = randomProof()
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof))
  return { proof, proofHash: Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('') }
}
export function delay(ms: number, signal: AbortSignal | undefined, lifetime: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted || lifetime.aborted) { reject(new ConnectError('cancelled')); return }
    const cleanup = () => {
      clearTimeout(timer); signal?.removeEventListener('abort', abort); lifetime.removeEventListener('abort', abort)
    }
    const abort = () => { cleanup(); reject(new ConnectError('cancelled')) }
    const timer = setTimeout(() => { cleanup(); resolve() }, ms)
    signal?.addEventListener('abort', abort, { once: true }); lifetime.addEventListener('abort', abort, { once: true })
  })
}
