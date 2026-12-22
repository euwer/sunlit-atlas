import { loadGuide } from './guide.ts'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { firstPanelImages } from '../src/guide-cache.ts'
import { fonts } from './fonts.ts'
import { build } from 'esbuild'
import { icon } from '../src/icons.ts'
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { root, output, readWorld } from './world.ts'
import { article, credits, escape as e, list, route } from '../src/content.ts'
import type { Place } from '../src/schema.ts'
const w = readWorld()
if (w.private && !process.env.ATLAS_CONTENT)
  throw Error('Use an external content workspace for private data')
const base = new URL(process.env.SITE_URL || 'http://localhost:3000').origin
mkdirSync(join(output, 'assets'), { recursive: true })
const put = (name: string, text: string) => writeFileSync(join(output, name), text)
const modelRevisions: Record<string, string> = {}
const copy = (from: string, to: string) => {
  const dest = join(output, to)
  copyFileSync(from, dest)
  if (w.survey && to.endsWith('.glb')) {
    const bytes = readFileSync(dest)
    const revision = createHash('sha256').update(bytes).digest('hex').slice(0, 24)
    modelRevisions[to.slice('assets/'.length, -4)] = revision
    // Keep the original file for static hosts and the offline pack.
    // The preview can stream the compressed form without a per-visit CPU spike.
    writeFileSync(dest + '.' + revision + '.gz', gzipSync(bytes, { level: 7 }))
  }
}
for (const file of [
  'relief.glb',
  'detail.glb',
  'field.png',
  ...(w.survey?.continent
    ? [
        'continent.glb',
        'continent-detail.glb',
        'continent-field.png',
        'continent-pigment.webp',
        'paint.webp',
      ]
    : []),
  ...w.districts.flatMap((d) => (d.extensions || []).map((id) => id + '.glb')),
  ...new Set((w.traffic || []).map((o) => o.model + '.glb')),
  ...w.districts.map((d) => d.id + '.glb'),
  ...w.districts.flatMap((d) => (d.approach ? [d.approach + '.glb'] : [])),
]) {
  copy(join(root, 'assets', file), 'assets/' + file)
}
for (const file of [
  'landmarks.glb',
  'groves.glb',
  'pigment.webp',
  'chapters.webp',
  'finish.webp',
  'biomes.webp',
])
  if (existsSync(join(root, 'assets', file))) copy(join(root, 'assets', file), 'assets/' + file)
put(
  'style.css',
  ['style', 'chapters', 'rail', 'type', 'cover', 'guide']
    .map((name) => readFileSync('src/' + name + '.css', 'utf8'))
    .join('\n')
    .replace(
      'url(/assets/chapters.webp)',
      w.illustrations?.length ? 'url(/assets/chapters.webp)' : 'none',
    ),
)
copy('src/sun.svg', 'sun.svg')
put(
  'credits.txt',
  [
    'LICENSE',
    ...['lucide', 'three', 'meshoptimizer'].map(
      (n) => 'node_modules/' + n + (n === 'meshoptimizer' ? '/LICENSE.md' : '/LICENSE'),
    ),
  ]
    .map((file) => file + '\n' + readFileSync(file, 'utf8'))
    .join('\n\n'),
)
fonts(output)
const guide = await loadGuide()
put(
  'world.json',
  JSON.stringify({
    ...w,
    modelRevisions: w.survey ? modelRevisions : undefined,
    guide,
    finishes: existsSync(join(root, 'assets', 'finish.webp')),
    biomes: existsSync(join(root, 'assets', 'biomes.webp')),
    pigment: existsSync(join(root, 'assets', 'pigment.webp')),
    extras: ['landmarks', 'groves'].filter((name) => existsSync(join(root, 'assets', name + '.glb'))),
  }),
)
await build({
  entryPoints: ['src/app.ts'],
  outdir: output,
  format: 'esm',
  target: 'es2022',
  bundle: true,
  splitting: true,
  minify: true,
  legalComments: 'inline',
})
function page(p?: Place) {
  const path = p ? route(p) : '/'
  const region = p && guide?.regions[p.id]
  // Let the browser discover the requested panel in parallel with the map.
  // District permalinks can also go straight to 3D without opening a panel.
  const preload =
    region && !w.districts.some((d) => d.id === p?.id)
      ? firstPanelImages(region)
          .map(
            (image) =>
              `<link rel="preload" as="image" href="/assets/guide/${e(image)}" fetchpriority="high">`,
          )
          .join('')
      : ''
  const title = (p ? p.name + ' · ' : '') + w.title + ' · Sunlit Atlas'
  const summary =
    p?.summary ||
    'Explore ' +
      w.places.length +
      ' places in ' +
      w.title +
      ' with a 3D map, place index and illustrated geography.'
  mkdirSync(join(output, path), { recursive: true })
  put(
    path + 'index.html',
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(title)}</title><meta name="description" content="${e(summary)}">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(summary)}">
<meta name="theme-color" content="#081b24">${w.private ? '<meta name="robots" content="noindex,nofollow">' : '<link rel="canonical" href="' + e(base + path) + '">'}
<link rel="icon" href="/sun.svg"><link rel="preload" href="/display.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/text.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">${preload}<script type="module" src="/app.js"></script></head>
<body><main id="reading"><nav><a href="/">Sunlit Atlas · ${e(w.title)}</a> · <a href="#index">Place index</a> · <a href="${e(w.source)}">Source ${icon('out')}</a></nav>
${p ? article(w, p, false) : `<h1>${e(w.title)}</h1><p>${e(summary)}</p>`}
<h2 id="index">Place index</h2>${list(w.places)}<footer>${credits(w)}</footer></main>
<div id="atlas" hidden></div></body></html>`,
  )
}
page()
w.places.forEach(page)
put(
  'robots.txt',
  w.private
    ? 'User-agent: *\nDisallow: /\n'
    : 'User-agent: *\nAllow: /\nSitemap: ' + base + '/sitemap.xml\n',
)
if (!w.private)
  put(
    'sitemap.xml',
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      ['/', ...w.places.map(route)]
        .map((path) => '<url><loc>' + e(base + path) + '</loc></url>')
        .join('') +
      '</urlset>',
  )
console.log(
  output,
  w.places.length,
  'places',
  w.private ? 'private, indexing disabled' : 'canonical origin ' + base,
)
