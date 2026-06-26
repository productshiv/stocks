import type { Request, Response } from 'express'

export function adminSecret(): string | undefined {
  return process.env.ADMIN_SECRET?.trim() || undefined
}

export function isAdminRequest(req: Request): boolean {
  const secret = adminSecret()
  return Boolean(secret && req.header('x-admin-secret') === secret)
}

export function requireAdmin(req: Request, res: Response): boolean {
  if (!adminSecret()) {
    res.status(503).json({ error: 'ADMIN_SECRET is not configured on the server' })
    return false
  }
  if (!isAdminRequest(req)) {
    res.status(401).json({ error: 'Unauthorized' })
    return false
  }
  return true
}
