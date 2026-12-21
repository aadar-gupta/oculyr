interface QuotaReply {
  readonly status: number
  readonly retryAfter: string | null
}
interface QuotaFixture {
  /** Exhaust the real committed source budget; return its server-computed retry delay. */
  prime(): Promise<number>
  attempt(index: number): Promise<QuotaReply>
  now?(): number
  wait?(ms: number): Promise<void>
}

/** Test setup may cross a minute; a denial inside a known window must never be retried away. */
export async function verifySharedSourceQuota(fixture: QuotaFixture): Promise<void> {
  const now = fixture.now ?? (() => performance.now())
  const wait = fixture.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  for (let window = 0; window < 3; window++) {
    const started = now()
    const retry = await fixture.prime()
    if (!Number.isInteger(retry) || retry < 0 || retry > 60) throw new Error('Invalid guest quota fixture delay')
    // SQL returns ceil(seconds remaining). Subtract one and include priming latency
    // to get a conservative monotonic lower bound without assuming clock alignment.
    const deadline = started + (retry - 1) * 1000
    if (retry < 2 || now() >= deadline) {
      await wait((retry + 1) * 1000)
      continue
    }
    let crossed = false
    for (let index = 0; index < 2; index++) {
      const reply = await fixture.attempt(index)
      if (reply.status !== 404 && reply.status !== 429) throw new Error('Unexpected guest quota HTTP status')
      if (reply.status === 429 && (!/^[1-9]\d?$/.test(reply.retryAfter ?? '') || Number(reply.retryAfter) > 60)) {
        throw new Error('Invalid guest quota Retry-After')
      }
      if (now() >= deadline) { crossed = true; break }
      if (reply.status !== 429) throw new Error('Forwarded-IP spoofing bypassed guest source quota')
    }
    if (crossed) continue
    return
  }
  throw new Error('Could not establish a stable guest quota test window')
}
