import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { Document, NodeIO, Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { checkField, checkModel } from '../scripts/check.ts'

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

function fixture() {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const positions = doc
    .createAccessor()
    .setBuffer(buffer)
    .setType('VEC3')
    .setArray(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 1]))
  const primitive = doc.createPrimitive().setAttribute('POSITION', positions)
  const mesh = doc.createMesh().addPrimitive(primitive)
  const node = doc.createNode().setMesh(mesh)
  const scene = doc.createScene().addChild(node)
  function indices(values: Uint16Array<ArrayBuffer>) {
    primitive.setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(values))
  }
  return { doc, mesh, node, scene, positions, primitive, indices, bytes: () => io.writeBinary(doc) }
}

test('reads plain and packed triangles in scene coordinates', async () => {
  const { node, doc, bytes, indices } = fixture()
  node.setTranslation([10, 0, 3])
  assert.deepEqual(await checkModel(await bytes(), 'district'), {
    triangles: 1,
    min: [9, 0, 3],
    max: [11, 1, 4],
  })
  indices(Uint16Array.of(0, 1, 2))
  await MeshoptEncoder.ready
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }))
  const compressed = await bytes()
  assert((await io.binaryToJSON(compressed)).json.extensionsUsed?.includes('EXT_meshopt_compression'))
  const packed = await checkModel(compressed, 'district')
  assert.equal(packed.triangles, 1)
  assert(Math.abs(packed.max[0] - 11) < 0.001)
})

test('district caps are exclusive and repeated meshes count for each instance', async () => {
  const { doc, mesh, scene, indices, bytes } = fixture()
  const array = Uint16Array.from({ length: 75_000 * 3 }, (_, i) => i % 3)
  indices(array.slice(0, -3))
  assert.equal((await checkModel(await bytes(), 'district')).triangles, 74_999)
  indices(array)
  await assert.rejects(checkModel(await bytes(), 'district'), /triangle count/)
  indices(array.slice(0, array.length / 2))
  scene.addChild(doc.createNode().setMesh(mesh))
  await assert.rejects(checkModel(await bytes(), 'district'), /triangle count/)
  await assert.rejects(checkModel(new Uint8Array(3 * 1024 ** 2), 'district'), /Maximum size/)
})

test('rejects invalid indices, positions, footprints and transforms outside the map', async () => {
  const f = fixture()
  f.indices(Uint16Array.of(0, 1, 3))
  await assert.rejects(checkModel(await f.bytes(), 'district'), /index/)
  f.indices(Uint16Array.of(0, 1, 2))
  f.positions.setElement(0, [NaN, 0, 0])
  await assert.rejects(checkModel(await f.bytes(), 'district'), /Non-finite/)
  f.positions.setElement(0, [-1, 0, 0])
  f.node.setScale([1, 1, 0])
  await assert.rejects(checkModel(await f.bytes(), 'district'), /footprint/)
  f.node.setScale([1, 1, 1]).setTranslation([100, 0, 0])
  await assert.rejects(checkModel(await f.bytes(), 'relief'), /bounds/)
})

test('accepts only static triangle meshes', async () => {
  for (const edit of [
    (f: ReturnType<typeof fixture>) => f.doc.createCamera(),
    (f: ReturnType<typeof fixture>) => f.doc.createAnimation(),
    (f: ReturnType<typeof fixture>) => f.primitive.setMode(Primitive.Mode.POINTS),
  ]) {
    const f = fixture()
    edit(f)
    await assert.rejects(checkModel(await f.bytes(), 'district'), /cameras|static triangles/)
  }
})

test('external images and buffers fail before any filesystem lookup', async () => {
  for (const key of ['images', 'buffers']) {
    const json = Buffer.from(
      JSON.stringify({ asset: { version: '2.0' }, [key]: [{ uri: 'missing.bin', byteLength: 12 }] }),
    )
    const bytes = Buffer.alloc(20 + Math.ceil(json.length / 4) * 4, 32)
    bytes.write('glTF')
    bytes.writeUInt32LE(2, 4)
    bytes.writeUInt32LE(bytes.length, 8)
    bytes.writeUInt32LE(bytes.length - 20, 12)
    bytes.write('JSON', 16)
    json.copy(bytes, 20)
    await assert.rejects(checkModel(bytes, 'district'), /external/)
  }
})

function chunk(type: string, payload: Buffer) {
  const chunk = Buffer.alloc(12 + payload.length)
  chunk.writeUInt32BE(payload.length)
  chunk.write(type, 4)
  payload.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return chunk
}

test('field validates pixel layout, compressed rows and chunk integrity', () => {
  const header = Buffer.from('00000708000003de0802000000', 'hex')
  const rows = Buffer.alloc(990 * (1 + 3 * 1800))
  const field = () =>
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ])
  const png = field()
  checkField(png)
  png[42] ^= 1
  assert.throws(() => checkField(png), /Corrupt/)
  rows[0] = 5
  assert.throws(() => checkField(field()), /filter/)
  header[3] = 0
  assert.throws(() => checkField(field()), /RGB8/)
})
