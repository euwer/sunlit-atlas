import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { createBasin, paintArchitecture } from './atmosphere.ts'
import { makeGlaze } from './glaze.ts'
import { paintLand } from './materials.ts'
import { clamp } from './camera.ts'
import type { World, Point, District } from './schema.ts'
import type { Overlay } from './viewer.ts'

type Orbit = { x: number; y: number; z: number; zoom: number; tilt: number; yaw: number }
const smooth = T.MathUtils.smoothstep
const mix = T.MathUtils.lerp

// A survey is one continuous metric space. The surface grid is authored in
// map units and the architecture in metres. Convert once, at the root nodes.
export async function makeSurvey(
  canvas: HTMLCanvasElement,
  w: World & { extras: string[] },
  overlay: Overlay,
  warn: (s: string) => void,
  onFocus: (id: string) => void,
) {
  const { meters, range } = w.survey!
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const scene = new T.Scene()
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
  })
  const glaze = makeGlaze(renderer)
  const camera = new T.PerspectiveCamera(42, 1, 0.35, 12000)
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const asset = async (id: string) => (await loader.loadAsync('/assets/' + id + '.glb')).scene
  const sun = new T.DirectionalLight(0xffece1, 2.4)
  sun.position.set(-338, 490, -315)
  Object.assign(sun.shadow.camera, {
    left: -370,
    right: 370,
    top: 370,
    bottom: -370,
    near: 1,
    far: 1700,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00015
  sun.shadow.normalBias = 0.112
  sun.shadow.intensity = 0.78
  sun.castShadow = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = T.PCFShadowMap
  scene.add(sun, sun.target, new T.HemisphereLight(0xfffaea, 0x8995bc, 1.9))
  const canal = w.districts.find((d) => d.canal)?.canal

  const sites = w.districts.map((d) => {
    const [x, y] = w.places.find((p) => p.id === d.id)!.point!
    return { d, x: x * meters, y: y * meters, base: d.base || 0 }
  })
  type Site = (typeof sites)[number]
  const getSite = (id?: string) => sites.find((t) => t.d.id === id)
  const home = (): Orbit => ({
    x: w.center[0] * meters,
    y: w.center[1] * meters,
    z: 15,
    zoom: 1,
    tilt: 1.2,
    yaw: 0.035,
  })
  let view = home(),
    target = home()
  let started = 0,
    frame = 0,
    last = 0,
    width = 1,
    height = 1,
    ratio = 1,
    interactive = false
  let focusId = '',
    intent: Site | undefined
  let ready = false
  const pending = new Map<string, Promise<boolean>>()
  const loaded = new Set<string>()
  const origin = new T.Vector3()
  const pointers = new Map<number, Point>()
  function project(x: number, y: number, z = 0): Point {
    const site = sites.find((a) => Math.abs(a.x - x * meters) < 1 && Math.abs(a.y - y * meters) < 1)
    const pos = origin
      .set(x * meters, site ? site.base + site.d.target : z * meters, -y * meters)
      .project(camera)
    return [((1 + pos.x) * width) / 2, ((1 - pos.y) * height) / 2]
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    camera.aspect = width / height
    camera.fov = height > width ? 56 : 42
    camera.updateProjectionMatrix()
    ratio = Math.min(devicePixelRatio, 1.65, Math.sqrt(1710000 / (width * height)))
    renderer.setSize(width, height, false)
    renderer.setPixelRatio(ratio)
    draw()
  }
  function draw() {
    if (ready && !frame) frame = requestAnimationFrame(render)
  }
  function model(id: string, site: Site) {
    const work = pending.get(id)
    if (work) return work
    const job = asset(id)
      .then((mesh) => {
        paintArchitecture(mesh)
        mesh.position.set(site.x, site.base, -site.y)
        scene.add(mesh)
        loaded.add(id)
        renderer.shadowMap.needsUpdate = true
        draw()
        return true
      })
      .catch(() => {
        warn('Some buildings could not load. The map and place guide are available.')
        pending.delete(id)
        return false
      })
    pending.set(id, job)
    return job
  }
  const stationLoads = sites.flatMap((site) => [
    model(site.d.id, site),
    ...(site.d.approach ? [model(site.d.approach, site)] : []),
  ])
  const [grid, field, pigment] = await Promise.all([
    asset('relief'),
    new T.TextureLoader().loadAsync('/assets/field.png'),
    new T.TextureLoader().loadAsync('/assets/pigment.webp').catch(() => null),
  ])
  if (canal) scene.add(createBasin(canal, field, meters))
  if (w.extras.includes('groves')) {
    const banks = await asset('groves')
    banks.scale.setScalar(meters)
    paintArchitecture(banks)
    scene.add(banks)
    loaded.add('groves')
  }
  if (pigment) pigment.anisotropy = 2
  function terrain(g: T.Group) {
    g.scale.setScalar(meters)
    paintLand(g, field, pigment, meters)
    scene.add(g)
  }
  terrain(grid)
  loaded.add('relief')
  let detailed: T.Group | undefined,
    detailRequested = false
  function requestDetail() {
    if (detailRequested || width <= 720) return
    detailRequested = true
    asset('detail')
      .then((mesh) => {
        terrain(mesh)
        detailed = mesh
        loaded.add('detail')
        draw()
      })
      .catch(() => warn('Using the lighter terrain mesh.'))
  }
  function station(site: Site, zoom = range / 120): Orbit {
    return {
      x: site.x,
      y: site.y + 3,
      z: site.base + site.d.target,
      zoom,
      tilt: site.d.canal ? 0.28 : 0.207,
      yaw: 0.21,
    }
  }
  function nearest(x: number, y: number) {
    let best = sites[0],
      distance = Infinity
    for (const s of sites) {
      const d = Math.hypot(s.x - x, s.y - y)
      if (d < distance) {
        distance = d
        best = s
      }
    }
    return { site: best, distance }
  }
  function render(now: number) {
    frame = 0
    if (!last) started = now
    const dt = last ? Math.max(1, Math.min(115, now - last)) : 24
    last = now
    const factor = motion.matches || now - started > 380 ? 1 : 1 - Math.exp(-dt / 80)
    let moving = false
    for (const key of ['zoom', 'tilt', 'yaw', 'x', 'y', 'z'] as const) {
      const difference = Math.abs(target[key] - view[key])
      if (
        difference < (key === 'zoom' ? 0.001 : key === 'tilt' || key === 'yaw' ? 0.0009 : 0.06) ||
        factor === 1
      )
        view[key] = target[key]
      else {
        moving = true
        view[key] =
          key === 'zoom'
            ? Math.exp(mix(Math.log(view.zoom), Math.log(target.zoom), factor))
            : mix(view[key], target[key], factor)
      }
    }
    const active = moving || pointers.size > 0
    const fast = active
    if (interactive !== fast) {
      interactive = fast
      renderer.setPixelRatio(
        fast ? Math.min(ratio, Math.max(0.36, Math.sqrt(180000 / (width * height)))) : ratio,
      )
    }
    const { x, y, z, zoom, tilt, yaw } = view
    const r = range / zoom
    const horizontal = r * Math.cos(tilt)
    camera.position.set(
      x + Math.sin(yaw) * horizontal,
      z + Math.sin(tilt) * r,
      -y + Math.cos(yaw) * horizontal,
    )
    camera.lookAt(x, z, -y)
    camera.updateMatrixWorld()
    if (zoom > 1.42) requestDetail()
    if (detailed) {
      detailed.visible = zoom > 1.8 && !fast
      grid.visible = !detailed.visible
    }
    const { site, distance } = nearest(x, y)
    const near = zoom > 2.65 && distance < 154 && loaded.has(site.d.id) ? site.d.id : ''
    if (near !== focusId) {
      focusId = near
      onFocus(near)
    }
    overlay(project, zoom, yaw)
    // During a gesture keep the same geometry and lighting. Defer only
    // the full-resolution stroke and water reflection pass until release.
    if (!fast && zoom > 1.64) glaze(scene, camera)
    else renderer.render(scene, camera)
    canvas.dataset.rendered = 'true'
    canvas.dataset.zoom = zoom.toFixed(3)
    canvas.dataset.range = r.toFixed(3)
    canvas.dataset.focus = near
    canvas.dataset.loaded = [...loaded].join(',')
    canvas.dataset.moving = String(active)
    if (moving) draw()
    else last = 0
  }
  function move() {
    started = performance.now()
    target.x = clamp(target.x, -555, 555)
    target.y = clamp(target.y, -485, 490)
    target.tilt = clamp(target.tilt, 0.115, 1.52)
    draw()
  }
  // Intersection of a screen ray with the horizontal plane at the focal
  // height. Solve it on the target orbit so burst wheel events accumulate.
  function rayOffset(dx: number, dy: number): Point {
    const a = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height
    const t = range / target.zoom
    const q = Math.max(0.12, Math.sin(target.tilt) + dy * a * Math.cos(target.tilt))
    const u = (dx * a * t * Math.sin(target.tilt)) / q,
      v = (-dy * a * t) / q
    const c = Math.cos(target.yaw),
      s = Math.sin(target.yaw)
    return [c * u - s * v, s * u + c * v]
  }
  function zoom(amount: number, dx = 0, dy = 0, _instant = false, hint?: string) {
    const prev = target.zoom
    const next = clamp(prev * amount, 0.58, 17)
    const [a, b] = rayOffset(dx, dy)
    const pointed = nearest(target.x + a, target.y + b)
    const center = nearest(target.x, target.y)
    const pick = getSite(hint)
    if (amount > 1) {
      if (pick) intent = pick
      else if (prev < 2.8 && pointed.distance < Math.min(210, 144 / prev)) intent = pointed.site
      else if (!intent && center.distance < 185) intent = center.site
    }
    const t = smooth(next, 1, range / 120)
    target.zoom = next
    if (next < range / 120 || prev < range / 120) {
      target.tilt = mix(1.2, intent?.d.canal ? 0.28 : 0.207, t)
      target.yaw = mix(0.035, 0.21, t)
    }
    const [c, d] = rayOffset(dx, dy)
    if (amount > 1 || prev > range / 120) {
      target.x += a - c
      target.y += b - d
    }
    if (intent) {
      const site = station(intent)
      if (amount > 1 && prev < range / 120) {
        const lock = pick ? 1 : clamp((next - 1.05) * 0.64, 0, 1)
        target.x = mix(target.x, site.x, lock)
        target.y = mix(target.y, site.y, lock)
      }
      target.z = mix(15, site.z, smooth(next, 1, 3.8))
      if (next <= 1.05) intent = undefined
    }
    if (next < 1.38) {
      target.x = mix(target.x, home().x, smooth(1.38 - next, 0, 0.4))
      target.y = mix(target.y, home().y, smooth(1.38 - next, 0, 0.4))
    }
    move()
  }
  function shift(dx: number, dy: number) {
    const [x, y] = rayOffset(dx, dy)
    target.x -= x
    target.y -= y
    if (target.zoom < 2.8) intent = undefined
    move()
  }
  let request = 0
  async function setDistrict(d?: District) {
    const ticket = ++request
    if (!d) return true
    const site = getSite(d.id)!
    if (!(await model(d.id, site))) throw Error('Missing architecture')
    if (request !== ticket) return false
    intent = site
    target = station(site)
    move()
    return true
  }
  function focus([x, y]: Point, zoomLevel: number, z = 0) {
    if (focusId && intent && zoomLevel === 2.65) {
      target = {
        ...station(intent),
        x: intent.x + x,
        y: intent.y + y,
        z: intent.base + z,
        zoom: range / 50,
        tilt: 0.39,
        yaw: x > 0 ? -0.3 : 0.27,
      }
    } else {
      const chosen = nearest(x * meters, y * meters).site
      intent = chosen
      target = {
        ...home(),
        x: x * meters,
        y: y * meters,
        z: chosen.base + 15,
        zoom: 1.77,
        tilt: 0.95,
        yaw: 0.12,
      }
      const [a, b] = rayOffset(width <= 720 ? 0 : -width * 0.135, width <= 720 ? -height * 0.175 : 0)
      target.x -= a
      target.y -= b
    }
    move()
  }
  function reset() {
    intent = undefined
    target = home()
    move()
  }
  function turn(a: number) {
    if (a) target.yaw += a
    else target.tilt = target.tilt > 0.97 ? 0.62 : 1.39
    move()
  }
  let dragged = 0
  const pins = document.getElementById('pins')!
  function gesture() {
    const [a, b] = Array.from(pointers.values())
    return b
      ? {
          x: (a[0] + b[0]) / 2,
          y: (a[1] + b[1]) / 2,
          length: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])),
        }
      : { x: a[0], y: a[1], length: 1 }
  }
  for (const surface of [canvas, pins]) {
    surface.onpointerdown = (e) => {
      if (pointers.size >= 2) return
      if (!pointers.size) dragged = 0
      else dragged = 12
      const pin = (e.target as Element).closest<HTMLElement>('.pin')
      const el = pin || canvas
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, [e.clientX, e.clientY])
    }
    surface.onpointermove = (e) => {
      if (!pointers.has(e.pointerId)) return
      const old = gesture()
      pointers.set(e.pointerId, [e.clientX, e.clientY])
      const now = gesture()
      const dx = now.x - old.x,
        dy = now.y - old.y
      dragged += Math.hypot(dx, dy)
      if (pointers.size === 2)
        zoom(now.length / old.length, now.x - width / 2, now.y - height / 2, true)
      if (focusId && pointers.size === 1 && !e.shiftKey && e.buttons !== 2) {
        target.yaw -= dx * 0.006
        target.tilt += dy * 0.004
        move()
      } else shift(dx, dy)
    }
    surface.onpointerup =
      surface.onpointercancel =
      surface.onlostpointercapture =
        (e) => {
          pointers.delete(e.pointerId)
          draw()
        }
    surface.onwheel = (e) => {
      e.preventDefault()
      const pin = (e.target as Element).closest<HTMLAnchorElement>('.pin')
      zoom(
        Math.exp(clamp(-e.deltaY * (e.deltaMode ? 0.04 : 0.002), -0.62, 0.62)),
        e.clientX - width / 2,
        e.clientY - height / 2,
        false,
        pin?.pathname.split('/')[2],
      )
    }
  }
  pins.addEventListener(
    'click',
    (e) => {
      if (dragged > 6 && e.detail) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true,
  )
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.ondblclick = (e) => zoom(1.72, e.clientX - width / 2, e.clientY - height / 2)
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true
    draw()
  })
  await Promise.all(stationLoads)
  ready = true
  new ResizeObserver(resize).observe(canvas.parentElement!)
  resize()
  return {
    focus,
    reset,
    zoom,
    setDistrict,
    shift,
    turn,
    draw,
    cancel: () => {
      request++
    },
  }
}
