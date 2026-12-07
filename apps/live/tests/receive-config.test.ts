import { describe, expect, it } from 'vitest'
import { receiveConfig } from '../src/receive-config.js'

const publicKey = 'sb_publishable_synthetic_fixture_only'
const config = (url: string, key = publicKey) => receiveConfig({
  VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key,
})
const legacy = (role: string, alg = 'HS256') =>
  [btoa(JSON.stringify({ alg, typ: 'JWT' })), btoa(JSON.stringify({ role })), 'synthetic-signature']
    .map(part => part.replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_')).join('.')

describe('receiveConfig', () => {
  it('distinguishes absent and incomplete config without reflecting inputs', () => {
    expect(receiveConfig({}).kind).toBe('unconfigured')
    expect(receiveConfig({ VITE_SUPABASE_URL: '   ' }).kind).toBe('unconfigured')
    expect(config('', publicKey).kind).toBe('invalid')
    expect(config('https://example.invalid', '').kind).toBe('invalid')
  })
  it('accepts only public publishable and legacy anon values at trusted root URLs', () => {
    const result = config(' https://example.invalid/ ')
    expect(result.kind).toBe('configured')
    expect(result.kind === 'configured' && result.options.projectUrl === 'https://example.invalid'
      && result.options.allowLocalhost !== true).toBe(true)
    expect(config('https://example.invalid', legacy('anon')).kind).toBe('configured')
  })
  it('enables explicit loopback HTTP wrappers, including IPv6', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      const result = config(`http://${host}:55321/`)
      expect(result.kind === 'configured' && result.options.allowLocalhost === true).toBe(true)
    }
  })
  it('rejects privileged keys, malformed legacy keys and unsupported algorithms', () => {
    for (const key of ['sb_secret_synthetic', legacy('service_role'), legacy('authenticated'), legacy('anon', 'none'),
      'a.b.c', 'sb_publishable_short', legacy('anon') + '.extra', 'sb_publishable_' + 'A'.repeat(513)]) {
      const result = config('https://example.invalid', key)
      expect(result.kind).toBe('invalid')
      expect(result.kind !== 'configured' && result.message === 'Receiving configuration is invalid. Contact the app administrator.').toBe(true)
    }
  })
  it('rejects malformed URL, parser normalization, userinfo, query, fragment, remote HTTP and paths', () => {
    for (const url of [
      'http://example.invalid', 'ftp://example.invalid', 'javascript:alert(1)', '//example.invalid',
      'https://example.invalid/path', 'https://example.invalid/.', 'https://example.invalid/%2e',
      'https://example.invalid?', 'https://example.invalid#', 'https://example.invalid/?x=1',
      'https://user:password@example.invalid', 'https://@example.invalid', 'https://example.invalid\\',
      'https://example.invalid:99999', 'http://127.1', 'http://2130706433', 'http://0x7f000001',
      'http://localhost.example.invalid', 'http://127.0.0.2', 'http://[::]', 'https://',
    ]) expect(config(url).kind).toBe('invalid')
  })
})
