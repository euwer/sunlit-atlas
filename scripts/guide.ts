import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { root, output } from './world.ts'
const name = z.string().min(1)
const url = z.url({ protocol: /^https$/ })
const image = z.string().regex(/^(art|champions)\/[a-zA-Z0-9._-]+\.(?:png|webp|jpg)$/)
const person = z.object({ id: name, name, title: z.string(), image, source: url })
const plate = z.object({
  id: name,
  title: z.string(),
  description: z
    .string()
    .nullish()
    .transform((t) => t || ''),
  image,
  source: url,
  credit: name.optional().default(''),
  page: url.optional(),
  detail: z
    .tuple([z.number().min(0).max(100), z.number().min(0).max(100), z.number().min(1).max(5)])
    .optional(),
})
const section = z.object({
  id: name,
  title: name,
  subtitle: z.string(),
  image,
  source: url,
  slides: z.array(plate).min(1),
  view: name.nullish().transform((v) => v ?? undefined),
})
const region = z.object({
  id: name,
  name,
  source: url,
  image,
  subtitle: z.string().optional(),
  facts: z.array(z.object({ label: name, description: z.string() })),
  champions: z.array(person),
  sections: z.array(section),
})
const guide = z.object({
  regions: z.record(name, region),
  places: z.record(name, z.array(plate)),
  champions: z.array(person),
  patch: name.optional(),
  credit: name.optional(),
})
export function loadGuide() {
  const dir = join(root, 'assets/guide'),
    file = join(dir, 'guide.json')
  if (!existsSync(file)) return
  const parsed = guide.parse(JSON.parse(readFileSync(file, 'utf8')))
  const assets = new Set<string>()
  function collect(value: unknown) {
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      if (key === 'image' && typeof child === 'string') assets.add(image.parse(child))
      else collect(child)
    }
  }
  collect(parsed)
  for (const path of assets) {
    const from = join(dir, path),
      to = join(output, 'assets/guide', path)
    if (!lstatSync(from).isFile()) throw Error('Missing local guide illustration ' + path)
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
  }
  return parsed
}
