declare module 'seek-bzip' {
  const decoder: { decode(input: Buffer, output: number | Buffer): Buffer }
  export default decoder
}
