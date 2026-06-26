import { pool, isDbReady } from './db.js'

export const BOOTSTRAP_ADMIN_EMAIL = 'shivamsrivastava947@gmail.com'

export interface AppAdmin {
  email: string
  isAdmin: boolean
  grantedBy: string | null
  createdAt: string
}

export function normalizeAdminEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function seedBootstrapAdmin(): Promise<void> {
  if (!pool) return
  await pool.query(
    `INSERT INTO app_admins (email, is_admin, granted_by)
     VALUES ($1, true, 'bootstrap')
     ON CONFLICT (email) DO UPDATE SET is_admin = true`,
    [BOOTSTRAP_ADMIN_EMAIL],
  )
}

/** Insert bootstrap admin when the table exists but has no active admins. */
export async function ensureBootstrapAdmin(): Promise<void> {
  if (!pool) return
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM app_admins WHERE is_admin = true`,
  )
  if (Number((rows[0] as { count: number }).count) === 0) {
    await seedBootstrapAdmin()
    console.log(`[admin] Bootstrapped first admin: ${BOOTSTRAP_ADMIN_EMAIL}`)
  }
}

export async function isAdminEmail(email: string): Promise<boolean> {
  if (!pool || !isDbReady()) return false
  await ensureBootstrapAdmin()
  const normalized = normalizeAdminEmail(email)
  const { rows } = await pool.query(
    `SELECT is_admin FROM app_admins WHERE LOWER(email) = $1 LIMIT 1`,
    [normalized],
  )
  return rows.length > 0 && Boolean((rows[0] as { is_admin: boolean }).is_admin)
}

export async function listAdmins(): Promise<AppAdmin[]> {
  if (!pool || !isDbReady()) return []
  await ensureBootstrapAdmin()
  const { rows } = await pool.query(
    `SELECT email, is_admin, granted_by, created_at
     FROM app_admins
     WHERE is_admin = true
     ORDER BY created_at ASC`,
  )
  return rows.map(row => ({
    email: String((row as { email: string }).email),
    isAdmin: Boolean((row as { is_admin: boolean }).is_admin),
    grantedBy: (row as { granted_by: string | null }).granted_by,
    createdAt: new Date(String((row as { created_at: string }).created_at)).toISOString(),
  }))
}

export async function grantAdmin(email: string, grantedBy: string): Promise<AppAdmin> {
  if (!pool || !isDbReady()) throw new Error('Database not configured')
  const normalized = normalizeAdminEmail(email)
  if (!normalized.includes('@')) throw new Error('Valid email is required')

  const { rows } = await pool.query(
    `INSERT INTO app_admins (email, is_admin, granted_by, created_at)
     VALUES ($1, true, $2, NOW())
     ON CONFLICT (email) DO UPDATE SET
       is_admin = true,
       granted_by = COALESCE(app_admins.granted_by, EXCLUDED.granted_by)
     RETURNING email, is_admin, granted_by, created_at`,
    [normalized, normalizeAdminEmail(grantedBy)],
  )
  const row = rows[0] as { email: string; is_admin: boolean; granted_by: string | null; created_at: string }
  return {
    email: row.email,
    isAdmin: row.is_admin,
    grantedBy: row.granted_by,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

export async function revokeAdmin(email: string, actorEmail: string): Promise<void> {
  if (!pool || !isDbReady()) throw new Error('Database not configured')
  const normalized = normalizeAdminEmail(email)
  const actor = normalizeAdminEmail(actorEmail)

  const { rows: adminRows } = await pool.query(
    `SELECT COUNT(*)::int AS count FROM app_admins WHERE is_admin = true`,
  )
  const adminCount = Number((adminRows[0] as { count: number }).count)
  if (adminCount <= 1) {
    throw new Error('Cannot revoke the last admin')
  }

  const { rowCount } = await pool.query(
    `UPDATE app_admins SET is_admin = false WHERE LOWER(email) = $1 AND is_admin = true`,
    [normalized],
  )
  if (!rowCount) {
    throw new Error('Admin not found')
  }

  if (normalized === actor) {
    // self-revoke allowed when another admin remains
    return
  }
}
