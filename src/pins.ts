import type { World, Place, District } from './schema.ts'
import type { Overlay } from './viewer.ts'
import { escape as e, route } from './content.ts'
import { icon } from './icons.ts'

export function makePins(layer: HTMLElement, w: World) {
  const major = new Map(w.labels.map((m) => [m.id, m]))
  const sites = new Set(w.districts.map((d) => d.id))
  let group = 'region',
    chosen = '',
    district: District | undefined
  const byId = new Map(w.places.map((p) => [p.id, p]))
  function anchor(p: Place) {
    const m = major.get(p.id),
      a = document.createElement('a')
    a.href = route(p)
    a.draggable = false
    a.title = p.name
    a.className = m ? 'major pin' : 'minor pin'
    if (sites.has(p.id)) a.classList.add('site')
    a.innerHTML = `<span class="seal">${m ? icon(m.icon) : sites.has(p.id) ? icon('box') : ''}</span><span class="place-name">${e(m?.text || p.name)}</span>`
    const [x, y] = p.point!,
      offset = m?.offset || [0, 0]
    layer.append(a)
    return { a, p, m, x: x + offset[0], y: y + offset[1] }
  }
  const pins = [
    ...w.labels.map((m) => byId.get(m.id)!),
    ...w.places
      .filter((p) => p.point && !major.has(p.id))
      .sort((a, b) => Number(sites.has(b.id)) - Number(sites.has(a.id))),
  ].map(anchor)
  const seas = w.seas.map((s) => {
    const a = document.createElement('span')
    a.textContent = s.name
    a.className = 'sea'
    layer.append(a)
    return { a, ...s }
  })
  const overlay: Overlay = (project, zoom) => {
    const width = innerWidth,
      height = innerHeight,
      mobile = width <= 720
    const obstacles: number[][] = []
    const panel = document.getElementById('panel')!
    const sheet = panel.hidden ? null : panel.getBoundingClientRect()
    const selected = pins.find((pin) => pin.p.id === chosen)
    for (const pin of selected ? [selected, ...pins.filter((pin) => pin !== selected)] : pins) {
      const { a, p, x, y, m } = pin
      const active = p.id === chosen
      const show =
        active ||
        (group === 'region'
          ? m
            ? zoom < 3.6
            : zoom > (mobile ? 3 : 2.05)
          : group === 'city'
            ? ['city', 'district'].includes(p.kind)
            : group === 'landmark'
              ? p.kind === 'landmark' || sites.has(p.id)
              : false)
      const [left, top] = project(x, y, 0.5)
      const tx = Math.round(left)
      let ty = Math.round(top) + (active && zoom > 3.1 ? 44 : 0)
      a.hidden = !!district || !show || left < 14 || left > width - 14 || top < 52 || top > height - 36
      if (a.hidden) continue
      const name = m?.text || p.name
      const half = (m ? (mobile ? 4.7 : width < 981 ? 6.6 : 7.7) : 3.8) * name.length + 5
      if (
        !active &&
        (tx - half < 1 || tx + half > width - 1 || ty < 74 || ty > height - (mobile ? 106 : 57))
      ) {
        a.hidden = true
        continue
      }
      if (m && pin.m?.offset?.[1]) {
        const center = project(x, p.point![1], 0.5)[1]
        const offset = pin.m.offset[1]
        const padding = mobile ? 18 : 28
        if (Math.abs(ty - center) < padding) ty = Math.round(center - Math.sign(offset) * padding)
      }
      if (!active && mobile && tx + half > width - 65 && ty > height - 415) {
        a.hidden = true
        continue
      }
      const box = [
        tx - half,
        ty - (m ? (mobile ? 24 : 31) : 16),
        tx + half,
        ty + (m ? (mobile ? 25 : 33) : 24),
      ]
      const collide = obstacles.some(
        ([l, t, r, b]) => box[0] < r && box[2] > l && box[1] < b && box[3] > t,
      )
      if (collide && !active) {
        a.hidden = true
        continue
      }
      a.inert =
        !!sheet &&
        box[0] < sheet.right &&
        box[2] > sheet.left &&
        box[1] < sheet.bottom &&
        box[3] > sheet.top
      obstacles.push(box)
      a.classList.toggle('active', active)
      a.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0) translate(-50%,-50%)'
    }
    for (const sea of seas) {
      const [x, y] = project(...sea.point)
      sea.a.hidden = !!district || group !== 'region' || zoom > 1.8 || mobile
      sea.a.style.transform =
        'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%) rotate(' + sea.angle + 'deg)'
    }
  }
  return {
    overlay,
    select(id: string, d?: District) {
      chosen = id
      district = d
    },
    group(value: string) {
      group = value
    },
  }
}
