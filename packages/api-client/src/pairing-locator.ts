// A public rendezvous ID only. Approval and the independent Live proof are still required.
const prefix = 'oculyr-glasses:1:'
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function pairingPayload(id: string): string {
  if (typeof id !== 'string' || id.length !== 36 || !uuidV4.test(id)) throw new Error('Invalid pairing ID')
  return prefix + id
}

export function parsePairingPayload(value: unknown): string | null {
  if (typeof value !== 'string' || value.length !== prefix.length + 36 || !value.startsWith(prefix)) return null
  const id = value.slice(prefix.length)
  return uuidV4.test(id) ? id : null
}
