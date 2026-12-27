// Only the public components read by the local 289 prerequisite check.
declare module 'node-forge' {
  type Component = { toString(radix: number): string }
  const forge: { pki: { privateKeyFromPem(pem: string): { n: Component; e: Component } } }
  export default forge
}
