import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, dedup, weld, meshopt, simplify } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
const [from, to, ratio] = process.argv.slice(2)
if (!to || from === to || !to.endsWith('.glb'))
  throw Error('Use npm run pack-model -- source.glb packed.glb [ratio]')
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(from)
await doc.transform(prune(), dedup(), weld())
if (ratio)
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Number(ratio), error: 0.005 }))
await doc.transform(
  meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeColor: 8 }),
)
await io.write(to, doc)
console.log(to, io.lastWriteBytes, 'bytes')
