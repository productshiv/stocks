// Scrub secrets from any message before it is returned to a client (MCP tool error,
// REST error). Defense-in-depth so an upstream error that happens to embed the Tatum
// API key or a gateway URL never leaks through the agent surface.
export function redactSecrets(message: string): string {
  let out = message
  const apiKey = process.env.TATUM_API_KEY
  if (apiKey && apiKey.length >= 8) {
    out = out.split(apiKey).join('***')
  }
  // Strip the key segment from any Tatum gateway URL (…gateway.tatum.io/<key>…).
  out = out.replace(/(gateway\.tatum\.io\/)[A-Za-z0-9._-]+/g, '$1***')
  // Redact anything that looks like a private key hex blob.
  out = out.replace(/0x[a-fA-F0-9]{64}/g, '0x***redacted***')
  return out
}
