export function resolvePlaywrightWorkers(override: string | undefined, ci: boolean): number {
  if (override === undefined) return ci ? 2 : 4
  const text = override.trim()
  const count = Number(text)
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(count) || count < 1) {
    throw new Error('PLAYWRIGHT_WORKERS must be a positive safe integer')
  }
  return count
}
