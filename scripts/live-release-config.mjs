import { pathToFileURL } from 'node:url'
import { receiveConfig } from '../apps/live/src/receive-config.ts'

const invalidConfiguration = 'Live release requires a hosted HTTPS Supabase URL and a public publishable/anon key; placeholders, local mode and privileged keys are forbidden.'

export function validateLiveReleaseConfig(env) {
  const config = receiveConfig(env)
  if (config.kind !== 'configured') throw new Error(invalidConfiguration)
  const url = new URL(config.options.projectUrl)
  if (url.protocol !== 'https:' || url.port ||
      !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) ||
      /your_|placeholder|example/i.test(config.options.publishableKey)) {
    throw new Error(invalidConfiguration)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    validateLiveReleaseConfig(process.env)
  } catch {
    console.error(invalidConfiguration)
    process.exitCode = 1
  }
}
