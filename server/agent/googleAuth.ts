// Verify a Google OAuth access token server-side (via Google's userinfo endpoint)
// so agent tokens are minted for the REAL signed-in identity, not a client-claimed
// userId. This closes impersonation of the durable MCP credential.
export interface GoogleIdentity {
  sub: string
  email: string | null
}

export async function verifyGoogleAccessToken(accessToken: string): Promise<GoogleIdentity | null> {
  const token = accessToken?.trim()
  if (!token) return null
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const profile = await res.json() as { sub?: string; email?: string }
    if (!profile?.sub) return null
    return { sub: profile.sub, email: profile.email ?? null }
  } catch {
    return null
  }
}
