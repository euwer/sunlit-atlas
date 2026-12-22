import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { createTraffic } from './traffic.ts'
import { createBasin, paintArchitecture, artSheet, tideClock } from './atmosphere.ts'
import { makeBackdrop } from './backdrop.ts'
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
  const atlas = w.survey!.continent
  const factor = atlas?.meters || meters
  const [offsetX, offsetY] = atlas?.origin || [0, 0]
  const east = (x: number) => (x - offsetX) * factor
  const north = (y: number) => (y - offsetY) * factor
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
  sun.position.set(-435, 465, 180)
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
  const backdrop = makeBackdrop(renderer, scene, camera)
  const canal = w.districts.find((d) => d.canal)?.canal

  const sites = w.districts.map((d) => {
    const [x, y] = w.places.find((p) => p.id === d.id)!.point!
    return { d, x: east(x), y: north(y), base: d.base || 0 }
  })
  type Site = (typeof sites)[number]
  const getSite = (id?: string) => sites.find((t) => t.d.id === id)
  const fit = () => {
    const aspect = window.innerWidth / window.innerHeight
    const vertical = aspect < 1 ? 56 : 42
    const distance =
      (factor * Math.max(w.height, w.width / aspect)) / (2 * Math.tan((vertical * Math.PI) / 360))
    return atlas ? range / distance : 1
  }
  const home = (): Orbit => ({
    x: east(w.center[0]),
    y: north(w.center[1]),
    z: 15,
    zoom: fit(),
    tilt: atlas ? 1.435 : 1.2,
    yaw: atlas ? 0 : 0.035,
  })
  let view = home(),
    target = home()
  let flight: { from: Orbit; start: number; duration: number } | undefined
  let frame = 0,
    last = 0,
    width = 1,
    height = 1,
    ratio = 1
  let focusId = '',
    intent: Site | undefined
  let ready = false
  const pending = new Map<string, Promise<boolean>>()
  const loaded = new Set<string>()
  const origin = new T.Vector3()
  const pointers = new Map<number, Point>()
  function project(x: number, y: number, z = 0): Point {
    const site = sites.find((a) => Math.abs(a.x - east(x)) < 1 && Math.abs(a.y - north(y)) < 1)
    const pos = origin
      .set(east(x), site ? site.base + site.d.target : z * factor, -north(y))
      .project(camera)
    return [((1 + pos.x) * width) / 2, ((1 - pos.y) * height) / 2]
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    camera.aspect = width / height
    camera.fov = height > width ? 56 : 42
    camera.updateProjectionMatrix()
    ratio = Math.max(1, Math.min(devicePixelRatio, 2.5, Math.sqrt(8355840 / (width * height))))
    renderer.setSize(width, height, false)
    renderer.setPixelRatio(ratio)
    sceneUpdate()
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
        backdrop.add(mesh)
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
  const loadArchitecture = () =>
    sites.flatMap((site) => [
      model(site.d.id, site),
      ...(site.d.approach ? [model(site.d.approach, site)] : []),
      ...(site.d.extensions || []).map((id) => model(id, site)),
    ])
  const deferCity = !!atlas && location.pathname === '/' && !location.search && !location.hash
  const stations = deferCity ? null : loadArchitecture()
  const landscape = Promise.all([
    asset('relief'),
    new T.TextureLoader().loadAsync('/assets/field.png'),
    new T.TextureLoader().loadAsync('/assets/pigment.webp').catch(() => null),
  ])

  let continental: T.Group | undefined,
    continentDetail: T.Group | undefined,
    upgrading = false
  let animation: ((time: number, camera: T.PerspectiveCamera) => void) | undefined
  let worldField: T.Texture | undefined
  let loadRegion: (() => void) | undefined
  if (atlas) {
    const [far, coast, farPigment, art] = await Promise.all([
      asset('continent'),
      new T.TextureLoader().loadAsync('/assets/continent-field.png'),
      new T.TextureLoader().loadAsync('/assets/continent-pigment.webp'),
      new T.TextureLoader().loadAsync('/assets/paint.webp'),
    ])
    art.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    artSheet.value = art
    worldField = coast
    const lay = (g: T.Group) => {
      g.scale.setScalar(factor)
      g.position.set(east(0), 0, -north(0))
      paintLand(g, coast, farPigment, factor, atlas.origin, meters)
      backdrop.add(g)
    }
    continental = far
    lay(far)
    loaded.add('continent')
    loadRegion = () => {
      if (upgrading) return
      upgrading = true
      asset('continent-detail')
        .then((g) => {
          lay(g)
          continentDetail = g
          loaded.add('continent-detail')
          draw()
        })
        .catch(() => warn('Detailed relief unavailable.'))
    }
  }
  const [grid, field, pigment] = await landscape
  if (canal)
    scene.add(
      createBasin(canal, field, meters, worldField || field, new T.Vector3(offsetX, -offsetY, factor)),
    )
  // Let the reader use the continental chart while the harbor streams.
  // Direct links still start at the requested camera with the fleet in place.
  async function populate() {
    const jobs: Promise<unknown>[] = stations || loadArchitecture()
    if (w.traffic?.length)
      jobs.push(
        createTraffic(scene, w.traffic, asset, paintArchitecture)
          .then((run) => {
            animation = run
          })
          .catch(() => warn('Traffic unavailable. The atlas is still navigable.')),
      )
    if (w.extras.includes('groves'))
      jobs.push(
        asset('groves')
          .then((banks) => {
            banks.scale.setScalar(meters)
            paintArchitecture(banks)
            backdrop.add(banks)
            loaded.add('groves')
          })
          .catch(() => warn('Planting details unavailable.')),
      )
    await Promise.all(jobs)
    renderer.shadowMap.needsUpdate = true
    sceneUpdate()
  }
  if (pigment) pigment.anisotropy = 2
  function terrain(g: T.Group) {
    g.scale.setScalar(meters)
    paintLand(g, field, pigment, meters, undefined, atlas ? meters : undefined)
    backdrop.add(g)
  }
  terrain(grid)
  loaded.add('relief')
  let detailed: T.Group | undefined,
    detailRequested = false
  function requestDetail() {
    if (detailRequested) return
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
  function station(site: Site, zoom = range / 130): Orbit {
    return {
      x: site.x,
      y: site.y + 3,
      z: site.base + site.d.target,
      zoom,
      tilt: site.d.canal ? 0.27 : 0.041,
      yaw: site.d.canal ? 0.21 : 0.168,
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
  let simulation = 0,
    previousTime = 0,
    scheduled = 0
  let dirty = true
  const sceneUpdate = () => {
    dirty = true
    draw()
  }
  // Interpolate radius geometrically to keep fractional wheel steps constant
  // on screen. Interpolate horizontal travel in proportion to radius to keep
  // the destination under the pointer across large changes of scale.
  function interpolate(start: Orbit, t: number) {
    const zoom = start.zoom * Math.pow(target.zoom / start.zoom, t)
    const span = 1 - start.zoom / target.zoom
    const travel = Math.abs(span) < 1e-5 ? t : (1 - start.zoom / zoom) / span
    const delta = target.yaw - start.yaw
    view = {
      x: mix(start.x, target.x, travel),
      y: mix(start.y, target.y, travel),
      z: mix(start.z, target.z, t),
      tilt: mix(start.tilt, target.tilt, t),
      zoom,
      yaw: start.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * t,
    }
  }
  function stopFlight() {
    if (!flight) return
    flight = undefined
    target = { ...view }
  }
  function travelTo(next: Orbit) {
    target = next
    const steps = Math.abs(Math.log(target.zoom / view.zoom))
    if (!canvas.dataset.rendered || motion.matches) {
      view = { ...next }
      flight = undefined
    } else
      flight = {
        from: { ...view },
        start: performance.now(),
        duration: clamp(580 + 214 * steps, 580, 1820),
      }
    move()
  }
  function render(now: number) {
    frame = 0
    const dt = last ? clamp(now - last, 1, 600) : 16
    if (!motion.matches && previousTime) simulation += clamp((now - previousTime) / 1000, 0, 1.25)
    previousTime = now
    tideClock.value = simulation
    last = now
    let moving = false
    const angle = target.yaw - view.yaw
    const unsettled =
      Math.abs(Math.log(view.zoom / target.zoom)) > 0.00017 ||
      Math.hypot(view.x - target.x, view.y - target.y, view.z - target.z) >
        (range / target.zoom) * 0.00012 ||
      Math.abs(target.tilt - view.tilt) > 0.00017 ||
      Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) > 0.00017
    if (flight && !motion.matches) {
      const progress = smooth(now, flight.start, flight.start + flight.duration)
      if (progress < 1) {
        interpolate(flight.from, progress)
        moving = true
      } else {
        view = { ...target }
        flight = undefined
      }
    } else if (!motion.matches && unsettled) {
      interpolate(view, 1 - Math.exp(-dt / (pointers.size ? 39 : 94)))
      moving = true
    } else {
      view = { ...target }
      flight = undefined
    }
    const active = moving || pointers.size > 0
    const { x, y, z, zoom, tilt, yaw } = view
    const r = range / zoom
    camera.near = Math.max(0.35, r * 0.013)
    camera.far = Math.max(1500, r * 3.1)
    camera.updateProjectionMatrix()
    const horizontal = r * Math.cos(tilt)
    camera.position.set(
      x + Math.sin(yaw) * horizontal,
      z + Math.sin(tilt) * r,
      -y + Math.cos(yaw) * horizontal,
    )
    camera.lookAt(x, z, -y)
    camera.updateMatrixWorld()
    if (!active && zoom > 0.056 && zoom < 0.42 && width > 720) loadRegion?.()
    // The dense terrain is useful only at the scale of a region.
    if (continentDetail) continentDetail.visible = zoom > 0.045 && zoom < 0.58
    if (continental) continental.visible = !continentDetail?.visible
    if (zoom > 0.42 || target.zoom > 1.5) requestDetail()
    animation?.(simulation, camera)
    canvas.dataset.clock = simulation.toFixed(3)
    if (detailed) {
      detailed.visible = zoom > 0.38
      grid.visible = !detailed.visible
    }
    const { site, distance } = nearest(x, y)
    const near = zoom > 2.65 && distance < 154 && loaded.has(site.d.id) ? site.d.id : ''
    if (near !== focusId) {
      focusId = near
      if (near && !flight) intent = site
      onFocus(near)
    }
    if (
      dirty ||
      active ||
      canvas.dataset.moving === 'true' ||
      canvas.dataset.focus !== near ||
      !canvas.dataset.rendered
    )
      overlay(project, zoom, yaw)
    backdrop.prepare(!active && !motion.matches && !dirty && !!animation && !document.hidden)
    dirty = false
    glaze(scene, camera)
    canvas.dataset.rendered = 'true'
    canvas.dataset.zoom = zoom.toFixed(7)
    canvas.dataset.range = r.toFixed(3)
    canvas.dataset.focus = near
    canvas.dataset.loaded = [...loaded].join(',')
    canvas.dataset.moving = String(active)
    if (moving) draw()
    else {
      last = 0
      if (!document.hidden && !motion.matches && animation) {
        const delay = r < 680 ? 0 : r < 2500 ? 30 : r < 15000 ? 64 : 150
        clearTimeout(scheduled)
        if (delay) scheduled = window.setTimeout(draw, delay)
        else draw()
      }
    }
  }
  function move() {
    dirty = true
    target.x = clamp(target.x, east(-100), east(100))
    target.y = clamp(target.y, north(-55), north(55))
    target.tilt = clamp(target.tilt, 0.035, 1.52)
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
    stopFlight()
    const prev = target.zoom

    const min = fit() * 0.58
    const [a, b] = rayOffset(dx, dy)
    const pointed = nearest(target.x + a, target.y + b)
    const pick = getSite(hint)
    const center = nearest(target.x, target.y)
    if (amount > 1) {
      if (pick) intent = pick
      else if (!intent && prev < 2.8 && pointed.distance < Math.min(600, 150 / prev))
        intent = pointed.site
      else if (!intent && center.distance < 192 && prev > 0.48) intent = center.site
      else if (!intent && !dx && !dy && atlas && center.distance < (range / prev) * 0.05)
        intent = center.site
    }
    // Preserve the point under the pointer in the same tangent plane.
    // The automatic descent is weighted by log distance so fractional
    // wheel deltas never kick the camera toward a marker in a single step.
    const closest = Math.min(pointed.distance, center.distance)
    const maxZoom = intent || !atlas ? 17 : mix(0.24, 17, 1 - smooth(closest, 210, 630))
    const next = clamp(prev * amount, min, Math.max(prev, maxZoom))
    if (Math.abs(prev - next) < 1e-8) return
    const grade = (zoom: number) => smooth(Math.log(zoom), Math.log(0.92), Math.log(range / 130))
    const level = (zoom: number) => (atlas ? mix(1.435, 1.2, smooth(zoom, 0.05, 0.92)) : 1.2)
    const canonical = (zoom: number) => mix(level(zoom), intent?.d.canal ? 0.27 : 0.041, grade(zoom))
    // Preserve a manually chosen orbit through small wheel reversals. Ease
    // deviations back to north only while retreating toward a wider chart.
    const retain = amount >= 1 ? 1 : Math.pow(Math.min(next, 4.2) / Math.min(prev, 4.2), 1.9)
    target.tilt = canonical(next) + (target.tilt - canonical(prev)) * retain
    const bearing = intent?.d.canal ? 0.21 : 0.168
    const delta = target.yaw - bearing * grade(prev)
    target.yaw = bearing * grade(next) + Math.atan2(Math.sin(delta), Math.cos(delta)) * retain
    target.zoom = next
    const [c, d] = rayOffset(dx, dy)
    const preserve = 1 - smooth(Math.max(next, prev), 0.82, 2.4)
    target.x += (a - c) * preserve
    target.y += (b - d) * preserve
    if (intent) {
      const site = station(intent)
      if (amount > 1 && prev < range / 130) {
        const strength = smooth(next, 0.085, 1.35)
        const ease = 1 - Math.exp(-Math.abs(Math.log(next / prev)) * (0.86 + strength * 3.4))
        target.x = mix(target.x, site.x, ease)
        target.y = mix(target.y, site.y, ease)
      }
      const baseline = (zoom: number) => mix(15, site.z, smooth(zoom, 0.7, 4.2))
      target.z = baseline(next) + (target.z - baseline(prev)) * retain
      if (amount < 1 && next <= 0.38) intent = undefined
    }
    if (atlas && next < 0.16 && amount < 1) {
      const approach = clamp((prev - next) / Math.max(1e-6, prev - fit() * 0.6), 0, 1)
      target.x = mix(target.x, home().x, approach)
      target.y = mix(target.y, home().y, approach)
      target.z = mix(target.z, 15, approach)
    }
    move()
  }
  function shift(dx: number, dy: number) {
    stopFlight()
    const amount = ((range / target.zoom) * 2 * Math.tan((camera.fov * Math.PI) / 360)) / height
    const c = Math.cos(target.yaw),
      s = Math.sin(target.yaw)
    const u = dx * amount,
      v = (-dy * amount) / Math.max(0.65, Math.sin(target.tilt))
    const [x, y] = [c * u - s * v, s * u + c * v]
    target.x -= x
    target.y -= y
    if (target.zoom < 2.8 && pointers.size < 2 && Math.hypot(dx, dy) > 0) intent = undefined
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
    travelTo(station(site))
    return true
  }
  function focus([x, y]: Point, zoomLevel: number, z = 0) {
    if (intent && zoomLevel === 2.65) {
      const stop = intent.d.stops.find((s) => s.point[0] === x && s.point[1] === y && s.point[2] === z)
      const [radius, tilt, yaw] = stop?.camera ?? [50, 0.39, x > 0 ? -0.3 : 0.27]
      target = {
        ...station(intent),
        x: intent.x + x,
        y: intent.y + y,
        z: intent.base + z,
        zoom: range / radius,
        tilt,
        yaw,
      }
    } else {
      const chosen = nearest(east(x), north(y)).site
      const local = sites.some((s) => s.x === east(x) && s.y === north(y))
      intent = local ? chosen : undefined
      target = {
        ...home(),
        x: east(x),
        y: north(y),
        z: local ? chosen.base + 15 : 180,
        zoom: local ? 1.77 : Math.min(0.175, fit() * zoomLevel),
        tilt: local ? 0.95 : 1.185,
        yaw: local ? 0.12 : 0,
      }
      const [a, b] = rayOffset(width <= 720 ? 0 : -width * 0.135, width <= 720 ? -height * 0.175 : 0)
      target.x -= a
      target.y -= b
    }
    travelTo(target)
  }
  function reset() {
    intent = undefined
    travelTo(home())
  }
  function turn(a: number) {
    stopFlight()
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
        stopFlight()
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
  document.addEventListener('visibilitychange', () => {
    previousTime = 0
    if (!document.hidden) draw()
  })
  motion.addEventListener('change', () => {
    previousTime = 0
    draw()
  })
  if (!deferCity) await populate()
  ready = true
  new ResizeObserver(resize).observe(canvas.parentElement!)
  resize()
  if (deferCity) requestAnimationFrame(() => void populate())
  return {
    focus,
    reset,
    zoom,
    setDistrict,
    shift,
    turn,
    draw: sceneUpdate,
    cancel: () => {
      request++
    },
  }
}
