import type { Request, Response } from 'express'
import { isDbReady } from './db.js'
import { isAdminEmail, normalizeAdminEmail } from './admins.js'

export function adminEmailFromHeader(req: Request): string | null {
  const email = req.header('x-admin-email')?.trim()
  if (!email || !email.includes('@')) return null
  return normalizeAdminEmail(email)
}

export async function requireAdmin(req: Request, res: Response): Promise<boolean> {
  if (!isDbReady()) {
    res.status(503).json({ error: 'Database not configured' })
    return false
  }
  const email = adminEmailFromHeader(req)
  if (!email) {
    res.status(401).json({ error: 'Sign in with Google — admin email required' })
    return false
  }
  const ok = await isAdminEmail(email)
  if (!ok) {
    res.status(403).json({ error: 'Not an admin' })
    return false
  }
  return true
}
