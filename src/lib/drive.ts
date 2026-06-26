// Google Drive appdata API helpers.
// Uses the `appDataFolder` space — files here are hidden from the user's Drive UI
// and only accessible by this application. Perfect for encrypted wallet backups.

const DRIVE_API = 'https://www.googleapis.com/drive/v3'
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'

export const DRIVE_BACKUP_NAME = 'tatum_wallet_v1.json'

export interface DriveBackupFile {
  id: string
  name: string
  modifiedTime: string | null
}

function driveAuth(accessToken: string): HeadersInit {
  return { Authorization: `Bearer ${accessToken}` }
}

function archiveBackupName(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `tatum_wallet_v1_${stamp}.json`
}

async function findBackupFileId(accessToken: string, name = DRIVE_BACKUP_NAME): Promise<string | null> {
  const res = await fetch(
    `${DRIVE_API}/files?spaces=appDataFolder&q=${encodeURIComponent(`name='${name}'`)}&fields=files(id)`,
    { headers: driveAuth(accessToken) },
  )
  if (!res.ok) throw new Error(`Drive search failed: ${res.status}`)
  const json = await res.json() as { files?: { id: string }[] }
  return json.files?.[0]?.id ?? null
}

async function renameDriveFile(accessToken: string, fileId: string, newName: string): Promise<void> {
  const res = await fetch(`${DRIVE_API}/files/${fileId}`, {
    method: 'PATCH',
    headers: { ...driveAuth(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  })
  if (!res.ok) throw new Error(`Drive rename failed: ${res.status}`)
}

async function createDriveBackupFile(accessToken: string, name: string, content: string): Promise<void> {
  const meta = JSON.stringify({ name, parents: ['appDataFolder'] })
  const form = new FormData()
  form.append('metadata', new Blob([meta], { type: 'application/json' }))
  form.append('file', new Blob([content], { type: 'application/json' }))
  const res = await fetch(`${UPLOAD_API}/files?uploadType=multipart`, {
    method: 'POST',
    headers: driveAuth(accessToken),
    body: form,
  })
  if (!res.ok) throw new Error(`Drive create failed: ${res.status}`)
}

/** List current + archived wallet backups in appDataFolder. */
export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const res = await fetch(
    `${DRIVE_API}/files?spaces=appDataFolder`
    + `&q=${encodeURIComponent("name contains 'tatum_wallet_v1' and trashed = false")}`
    + '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc',
    { headers: driveAuth(accessToken) },
  )
  if (!res.ok) throw new Error(`Drive list failed: ${res.status}`)
  const json = await res.json() as { files?: DriveBackupFile[] }
  return json.files ?? []
}

/** Fetch backup JSON by Drive file id. */
export async function fetchDriveBackupById(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(
    `${DRIVE_API}/files/${fileId}?alt=media`,
    { headers: driveAuth(accessToken) },
  )
  if (!res.ok) throw new Error(`Drive read failed: ${res.status}`)
  return res.text()
}

/** Fetch the active backup JSON string from Drive, or null if none exists. */
export async function fetchDriveBackup(accessToken: string): Promise<string | null> {
  const fileId = await findBackupFileId(accessToken)
  if (!fileId) return null
  return fetchDriveBackupById(accessToken, fileId)
}

/**
 * Save backup to Drive. If the active backup file already exists, rename it with
 * a timestamp before writing the new current backup — never silently overwrite.
 */
export async function saveDriveBackup(accessToken: string, content: string): Promise<void> {
  const existingId = await findBackupFileId(accessToken)
  if (existingId) {
    await renameDriveFile(accessToken, existingId, archiveBackupName())
  }
  await createDriveBackupFile(accessToken, DRIVE_BACKUP_NAME, content)
}
