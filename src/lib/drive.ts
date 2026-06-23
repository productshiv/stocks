// Google Drive appdata API helpers.
// Uses the `appDataFolder` space — files here are hidden from the user's Drive UI
// and only accessible by this application. Perfect for encrypted wallet backups.

const DRIVE_API  = 'https://www.googleapis.com/drive/v3'
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'
const BACKUP_NAME = 'tatum_wallet_v1.json'

async function findBackupFileId(accessToken: string): Promise<string | null> {
  const res = await fetch(
    `${DRIVE_API}/files?spaces=appDataFolder&q=name%3D'${BACKUP_NAME}'&fields=files(id)`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  )
  if (!res.ok) throw new Error(`Drive search failed: ${res.status}`)
  const json = await res.json() as { files?: { id: string }[] }
  return json.files?.[0]?.id ?? null
}

/** Fetch the raw backup JSON string from Drive, or null if none exists. */
export async function fetchDriveBackup(accessToken: string): Promise<string | null> {
  const fileId = await findBackupFileId(accessToken)
  if (!fileId) return null
  const res = await fetch(
    `${DRIVE_API}/files/${fileId}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  )
  if (!res.ok) throw new Error(`Drive read failed: ${res.status}`)
  return res.text()
}

/** Save (create or overwrite) the backup JSON string to Drive appDataFolder. */
export async function saveDriveBackup(accessToken: string, content: string): Promise<void> {
  const fileId = await findBackupFileId(accessToken)
  const blob   = new Blob([content], { type: 'application/json' })

  if (fileId) {
    // PATCH existing file (media-only upload)
    const res = await fetch(`${UPLOAD_API}/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: blob,
    })
    if (!res.ok) throw new Error(`Drive update failed: ${res.status}`)
  } else {
    // Multipart upload: metadata + content in one request
    const meta = JSON.stringify({ name: BACKUP_NAME, parents: ['appDataFolder'] })
    const form = new FormData()
    form.append('metadata', new Blob([meta], { type: 'application/json' }))
    form.append('file', blob)
    const res = await fetch(`${UPLOAD_API}/files?uploadType=multipart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    })
    if (!res.ok) throw new Error(`Drive create failed: ${res.status}`)
  }
}
