declare module 'seek-bzip' {
  const decoder: { decode(input: Buffer, output: number): Buffer }
  export default decoder
}
