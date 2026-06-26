/// <reference types="vite/client" />

declare module '@portal-hq/eject-js' {
  function recoverSecp256k1Key(
    clientDkgResult: string | Record<string, unknown>,
    serverDkgResult: string | Record<string, unknown>,
    littleEndian?: boolean,
  ): Promise<string>
  function recoverEd25519Key(
    clientDkgResult: string | Record<string, unknown>,
    serverDkgResult: string | Record<string, unknown>,
    littleEndian?: boolean,
  ): Promise<string>

  const eject: {
    recoverSecp256k1Key: typeof recoverSecp256k1Key
    recoverEd25519Key: typeof recoverEd25519Key
  }
  export default eject
}
