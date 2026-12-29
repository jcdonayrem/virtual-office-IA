import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
)

// Load only the package-level .env. Existing process variables take precedence.
const ENV_FILE = path.join(PACKAGE_ROOT, '.env')

if (fs.existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE)
}

const requestedMode = (process.env.VIRTUAL_OFFICE_MODE || 'local')
  .trim()
  .toLowerCase()

if (!['local', 'cloud'].includes(requestedMode)) {
  throw new Error(
    'Invalid VIRTUAL_OFFICE_MODE. Expected "local" or "cloud".',
  )
}

export const OFFICE_MODE = requestedMode

const supabasePublicKey =
  process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
  process.env.SUPABASE_ANON_KEY?.trim() ||
  null

if (OFFICE_MODE === 'cloud') {
  const missingVariables = []

  if (!process.env.SUPABASE_URL?.trim()) {
    missingVariables.push('SUPABASE_URL')
  }
  if (!supabasePublicKey) {
    missingVariables.push('SUPABASE_PUBLISHABLE_KEY or SUPABASE_ANON_KEY')
  }

  if (missingVariables.length > 0) {
    throw new Error(
      `Cloud mode requires these environment variables: ${missingVariables.join(', ')}`,
    )
  }

  let supabaseUrl

  try {
    supabaseUrl = new URL(process.env.SUPABASE_URL.trim())
  } catch {
    throw new Error('SUPABASE_URL must be a valid URL.')
  }

  if (
    !['https:', 'http:'].includes(supabaseUrl.protocol) ||
    (supabaseUrl.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(supabaseUrl.hostname))
  ) {
    throw new Error(
      'SUPABASE_URL must use HTTPS, except for local development.',
    )
  }
}

export const OFFICE_CONFIG = Object.freeze({
  mode: OFFICE_MODE,
  packageRoot: PACKAGE_ROOT,
})

export const OFFICE_PUBLIC_CONFIG = Object.freeze({
  mode: OFFICE_MODE,
  supabaseUrl: OFFICE_MODE === 'cloud'
    ? process.env.SUPABASE_URL.trim()
    : null,
  supabasePublicKey: OFFICE_MODE === 'cloud'
    ? supabasePublicKey
    : null,
})
