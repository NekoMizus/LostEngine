// Compile the local 289 runtime without executing its setup scripts or writing into Engine.
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
export async function runtime(engine) {
  const root = path.join(engine, 'src')
  const outdir = path.resolve('dist/runtime')
  const entries = fs
    .readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => path.join(root, f))
  await build({
    entryPoints: entries,
    outdir,
    outbase: root,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    plugins: [
      {
        name: 'local-world',
        setup(builder) {
          builder.onLoad({ filter: /\.ts$/ }, ({ path: file }) => {
            let code = fs
              .readFileSync(file, 'utf8')
              .replaceAll(".ts', import.meta.url)", ".js', import.meta.url)")
              .replace(
                "fs.readFileSync('data/config/private.pem',",
                'fs.readFileSync(process.env.LOSTENGINE_LOCAL_KEY,',
              )
            if (file === path.join(root, 'web.ts')) {
              // Keep the client's routes, omit the management listener and restrict the bind address.
              code = code
                .split('export async function startWeb()')[0]
                .replace(/^import .*setupRoutes.*$/m, '')
                .replace(/^import .*prom-client.*$/m, '')
              code += `export async function startWeb(){
            const address=await fastify.listen({port:0,host:'127.0.0.1'})
            Environment.web.allowedOrigin=address
            return address
          }`
            }
            return { loader: 'ts', contents: code }
          })
        },
      },
    ],
  })
  fs.cpSync(path.join(root, '3rdparty'), path.join(outdir, '3rdparty'), { recursive: true })
  fs.writeFileSync(
    path.join(outdir, 'package.json'),
    JSON.stringify({ type: 'module', imports: { '#/*': './*', '#3rdparty/*': './3rdparty/*' } }),
  )
}
