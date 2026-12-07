import { pathToFileURL } from 'node:url'
import { cloudConfig } from '../apps/studio/src/auth-config.ts'

const invalidConfiguration = 'Studio release requires a hosted HTTPS Supabase URL and a public publishable/anon key; placeholders, local mode and privileged keys are forbidden.'

export function validateStudioReleaseConfig(env) {
  const config = cloudConfig(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)
  if (config.kind !== 'configured') throw new Error(invalidConfiguration)
  const url = new URL(config.url)
  if (url.protocol !== 'https:' || url.port ||
      !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) ||
      /your_|placeholder|example/i.test(config.key)) {
    throw new Error(invalidConfiguration)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    validateStudioReleaseConfig(process.env)
  } catch {
    // Fixed diagnostics must never echo supplied keys or URLs.
    console.error(invalidConfiguration)
    process.exitCode = 1
  }
}
