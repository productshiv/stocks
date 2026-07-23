import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * Load ../.env.local into process.env (does not override existing env).
 * Import this module first from server entrypoints so other modules see the vars.
 */
export function loadEnv(): void {
  try {
    const raw = readFileSync(resolve(__dirname, '../.env.local'), 'utf8')
    for (const line of raw.split('\n')) {
      const stripped = line.trim()
      if (!stripped || stripped.startsWith('#')) continue
      const eq = stripped.indexOf('=')
      if (eq < 0) continue
      const key = stripped.slice(0, eq).trim()
      const value = stripped.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      if (key && !(key in process.env)) process.env[key] = value
    }
  } catch {
    // .env.local optional (production may inject env directly)
  }
}

loadEnv()
