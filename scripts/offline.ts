/** Bundle a private review copy with embedded assets. No server is used. */
import { build } from 'esbuild'
import { join } from 'node:path'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { output, readWorld } from './world.ts'
import { article, escape } from '../src/content.ts'

const w = readWorld()
const read = (file: string) => readFileSync(join(output, file))
const data = (file: string, mime: string) => 'data:' + mime + ';base64,' + read(file).toString('base64')
const blobs: Record<string, string> = {}
for (const name of [
  'relief',
  'detail',
  'groves',
  'landmarks',
  'continent',
  'continent-detail',
  ...w.districts.flatMap((d) => d.extensions || []),
  ...(w.traffic || []).map((t) => t.model),
  ...w.districts.flatMap((d) => [d.id, ...(d.approach ? [d.approach] : [])]),
]) {
  const path = 'assets/' + name + '.glb'
  if (existsSync(join(output, path))) blobs['/' + path] = data(path, 'model/gltf-binary')
}
blobs['/assets/field.png'] = data('assets/field.png', 'image/png')
if (existsSync(join(output, 'assets/pigment.webp')))
  blobs['/assets/pigment.webp'] = data('assets/pigment.webp', 'image/webp')
if (w.survey?.continent)
  for (const name of ['continent-field.png', 'continent-pigment.webp', 'paint.webp'])
    blobs['/assets/' + name] = data(
      'assets/' + name,
      name.endsWith('.png') ? 'image/png' : 'image/webp',
    )
for (const file of ['finish.webp', 'biomes.webp']) {
  const name = 'assets/' + file
  if (existsSync(join(output, name))) blobs['/' + name] = data(name, 'image/webp')
}
// A build directory can contain older fingerprinted copies. Only embed
// the assets referenced by the current world, once per portrait strip.
const guideFiles = new Set<string>()
const world = JSON.parse(read('world.json').toString(), (key, value) => {
  if (
    key === 'image' &&
    typeof value === 'string' &&
    /^(art|champions)\/[a-zA-Z0-9._-]+\.(?:png|webp|jpg)$/.test(value)
  )
    guideFiles.add(value)
  return value
})
for (const item of guideFiles) {
  const name = 'assets/guide/' + item
  blobs['/' + name] = data(
    name,
    name.endsWith('.webp') ? 'image/webp' : name.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
  )
}
let css = read('style.css').toString()
for (const name of ['display.woff2', 'text.woff2', 'assets/chapters.webp']) {
  const value = existsSync(join(output, name))
    ? data(name, name.endsWith('woff2') ? 'font/woff2' : 'image/webp')
    : ''
  css = css.replaceAll('url(/' + name + ')', 'url(' + value + ')')
}
const sun = data('sun.svg', 'image/svg+xml')
const root = read('index.html')
  .toString()
  .replace(/<link[^>]+>/g, '')
  .replace(/<script [^>]+><\/script>/, '')
  .replace('</head>', () => '<link rel="icon" href="' + sun + '"><style>' + css + '</style></head>')
  .replace(
    '<footer>',
    () =>
      w.places
        .map((p) => '<section id="entry-' + p.id + '">' + article(w, p, false) + '</section>')
        .join('') + '<footer>',
  )
  .replace(/href="\/places\/([a-z0-9-]+)\/"/g, 'href="#entry-$1"')
  .replace('href="/"', 'href="#atlas"')
  .replace(
    '</footer>',
    () =>
      '</footer><pre id="credits" style="white-space:pre-wrap">' +
      escape(read('credits.txt').toString()) +
      '</pre>',
  )
  .replaceAll('href="/credits.txt"', 'href="#credits"')
const script = await build({
  entryPoints: ['src/app.ts'],
  format: 'iife',
  target: 'es2022',
  write: false,
  bundle: true,
  minify: true,
  legalComments: 'inline',
})
const pack = { assets: blobs, world, sun }
const js =
  'window.atlasPack=' +
  JSON.stringify(pack).replaceAll('<', '\\u003c') +
  ';\n' +
  script.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const file = join(output, '..', w.survey ? 'survey-review.html' : 'atlas-review.html')
writeFileSync(
  file,
  root.replace('</body>', () => '<script>' + js + '</script></body>'),
)
console.log(file)
