// Run with `node tests/zoom.ts` against a served survey world.
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright-core'
import { route } from '../src/content.ts'
import { minimumPitch } from '../src/camera.ts'
import type { World } from '../src/schema.ts'

const url = new URL(process.env.TEST_URL || 'http://127.0.0.1:3000')
const response = await fetch(new URL('/world.json', url))
assert(response.ok, 'Cannot fetch world.json: ' + response.status)
const world = (await response.json()) as World & { survey?: { meters: number; range: number } }
assert(world.survey && world.survey.meters > 0 && world.survey.range > 0, 'Expected a survey world')
const homeRange = world.survey.range
for (const district of world.districts)
  assert(world.places.find((p) => p.id === district.id)?.point, 'Missing anchor for ' + district.id)
const first = world.districts[0]
assert(first?.stops.length, 'The first district must have a viewpoint')
const anchor = world.places.find((p) => p.id === first.id)!
const pin = '#pins .major[href="' + route(anchor) + '"]'
const asset = '/assets/' + first.id + '.glb'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})

async function state(page: Page) {
  return page.locator('#view').evaluate(({ dataset }) => ({
    zoom: Number(dataset.zoom),
    range: Number(dataset.range),
    loaded: (dataset.loaded || '').split(',').filter(Boolean),
    focus: dataset.focus,
    pitch: Number(dataset.pitch),
    yaw: Number(dataset.yaw),
    center: dataset.center,
  }))
}

// Require a new frame as well as a stationary camera. A Playwright input
// can finish before the browser delivers the corresponding event.
async function changed(page: Page, before: number, direction: 1 | -1) {
  await page.waitForFunction(
    ({ before, direction }) => {
      const data = document.querySelector<HTMLCanvasElement>('#view')?.dataset
      return data?.moving === 'false' && (Number(data.zoom) - before) * direction > 0
    },
    { before, direction },
  )
  const view = await state(page)
  assert(Number.isFinite(view.range) && view.range > 0, 'Invalid camera distance')
  // Both attributes are rounded independently. Their product stays constant
  // when the same perspective camera is used across scales.
  assert(Math.abs(view.range * view.zoom - homeRange) < 1, 'World zoom changed coordinate systems')
  if (world.survey?.continent)
    assert(view.pitch >= minimumPitch(view.range) - 0.00001, 'Camera below the distance limit')
  return view
}

async function keyboard(page: Page, home: number) {
  await page.focus('#view')
  const start = await state(page)
  await page.keyboard.press('+')
  await changed(page, start.zoom, 1)
  for (let i = 0; i < 5; i++) await page.keyboard.press('-')
  await page.waitForFunction((min) => {
    const data = document.querySelector<HTMLCanvasElement>('#view')?.dataset
    return data?.moving === 'false' && Math.abs(Number(data.zoom) - min) < 0.000001
  }, home)
  const view = await state(page)
  assert.equal(view.zoom, home, 'Zoom out must stop at the overview')
  await page.keyboard.press('Home')
  const reset = await state(page)
  assert.equal(reset.zoom, home)
  assert.equal(reset.focus, '')
}

async function pinch(page: Page) {
  const session = await page.context().newCDPSession(page)
  const gesture = async (from: number, to: number) => {
    const points = (r: number) => [
      { x: 195 - r, y: 380, id: 1 },
      { x: 195 + r, y: 380, id: 2 },
    ]
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(from) })
    for (const r of [(from + to) / 2, to])
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(r) })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const start = await state(page)
  await gesture(54, 92)
  const near = await changed(page, start.zoom, 1)
  await gesture(92, 54)
  const far = await changed(page, near.zoom, -1)
  assert(near.range < start.range && far.range > near.range)
  assert.equal(await page.evaluate(() => visualViewport?.scale), 1, 'The browser itself zoomed')
}

async function approach(page: Page) {
  const overview = await state(page)
  assert(overview.zoom > 0 && overview.zoom <= 1)
  await page.locator(pin + ' .seal').hover()
  await page.mouse.wheel(0, -320)
  let view = await changed(page, overview.zoom, 1)
  assert(view.zoom < 2 && view.range < overview.range)
  assert(await page.isVisible(pin), 'District label disappeared before zoom 2')
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width / 2, height / 2)
  for (let i = 0; i < 14 && view.zoom < 5.5; i++) {
    const previous = view
    await page.mouse.wheel(0, -320)
    view = await changed(page, previous.zoom, 1)
    assert(view.range < previous.range, 'Camera pulled back while zooming in')
  }
  assert(view.zoom > 5.5, 'World zoom reset on entering the district')
  assert(!(await page.isVisible(pin)), 'Overview label occludes the district')
}

async function district(page: Page) {
  await approach(page)
  await page.waitForFunction((id) => {
    const data = document.querySelector<HTMLCanvasElement>('#view')?.dataset
    return data?.focus === id && data.loaded?.split(',').includes(id) && data.moving === 'false'
  }, first.id)
  await page.locator('#stop').waitFor()
  assert.equal(await page.locator('#leave').count(), 0)
  assert.equal(await page.getByRole('button', { name: /back to (the )?map/i }).count(), 0)
  return state(page)
}

async function roundTrip(page: Page, requests: string[]) {
  const home = (await state(page)).zoom
  const near = await district(page)
  await page.selectOption('#stop', { label: first.stops[0].name })
  assert.equal(await page.locator('#stop option:checked').textContent(), first.stops[0].name)
  let view = await changed(page, near.zoom, 1)
  assert(view.range < near.range, 'Choosing a viewpoint did not approach it')
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width / 2, height / 2)
  for (let i = 0; i < 16 && view.zoom > home * 1.2; i++) {
    await page.mouse.wheel(0, 320)
    const next = await changed(page, view.zoom, -1)
    assert(next.range > view.range, 'Camera moved closer while zooming out')
    view = next
  }
  assert(view.zoom <= home * 1.2 && !view.focus, 'Wheel could not leave the district')
  await page.locator('#stop').waitFor({ state: 'hidden' })
  for (const id of near.loaded) assert(view.loaded.includes(id), 'Evicted on zoom out: ' + id)
  await keyboard(page, home)
  const again = await district(page)
  for (const id of near.loaded) assert(again.loaded.includes(id), 'Missing on re-entry: ' + id)
  assert(requests.includes(asset), 'No request for the district mesh')
  assert.equal(
    requests.length,
    new Set(requests).size,
    'A mesh was fetched again: ' + requests.join(', '),
  )
}

async function orbit(page: Page) {
  const before = await state(page)
  const { width, height } = page.viewportSize()!
  const x = width * 0.53,
    y = height * 0.52
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x + 80, y + (before.pitch > 1 ? -218 : 74))
  await page.mouse.up({ button: 'right' })
  await page.waitForFunction((yaw) => {
    const d = document.querySelector('canvas')?.dataset
    return d?.moving === 'false' && Math.abs(Number(d.yaw) - yaw) > 0.25
  }, before.yaw)
  const after = await state(page)
  assert(Math.abs(after.pitch - before.pitch) > 0.2, 'Right drag should change pitch')
  if (world.survey?.continent && !before.focus) {
    assert(
      Math.abs(after.pitch - minimumPitch(after.range)) < 0.00001,
      'Right drag must stop at the world pitch limit',
    )
  }
  assert.equal(after.range, before.range)
  assert.equal(after.center, before.center, 'Orbit panned the map')
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.wheel(0, -150)
  const closer = await changed(page, after.zoom, 1)
  assert.equal(closer.yaw, after.yaw)
  assert(Math.abs(closer.pitch - after.pitch) < 0.015, 'Wheel changed tilt too much')
  await page.mouse.wheel(0, 150)
  const back = await changed(page, closer.zoom, -1)
  assert.equal(back.pitch, after.pitch)
  assert.equal(back.yaw, after.yaw)
  if (!before.focus) {
    await page.mouse.wheel(0, -240)
    await changed(page, back.zoom, 1)
  }
  const centered = await state(page)
  await page.mouse.down({ button: 'left' })
  await page.mouse.move(width / 2 - 40, height / 2 + 18)
  await page.mouse.up({ button: 'left' })
  await page.waitForFunction((center) => {
    const d = document.querySelector('canvas')?.dataset
    return d?.moving === 'false' && d.center !== center
  }, centered.center)
  const moved = await state(page)
  assert.equal(moved.yaw, centered.yaw)
  assert.equal(moved.pitch, centered.pitch)
}
async function run(mode: 'desktop' | 'touch' | 'missing' | 'orbit') {
  const mobile = mode === 'touch'
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 864, height: 540 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: mode === 'desktop' ? 'no-preference' : 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(90000)
  const requests: string[] = []
  const errors: string[] = []
  const warnings: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    if (
      mode === 'missing' &&
      new URL(m.location().url || '/', url).pathname === asset &&
      m.text().includes('503')
    )
      return
    errors.push(m.text())
  })
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.endsWith('.glb')) requests.push(path)
  })
  if (mode === 'missing') {
    // Streaming can fail before the first frame, and the notice is transient.
    await page.exposeFunction('recordWarning', (text: string) => warnings.push(text))
    await page.addInitScript(() => {
      const record = (window as Window & { recordWarning?: (text: string) => void }).recordWarning
      new MutationObserver(() => {
        const status = document.querySelector('#message')
        if (status?.textContent && /unavailable|failed|unable|could not/i.test(status.textContent))
          record?.(status.textContent)
      }).observe(document, { childList: true, subtree: true })
    })
    await page.route(
      (u) => u.pathname === asset,
      (r) => r.fulfill({ status: 503, body: '' }),
    )
  }
  try {
    await page.goto(url.href)
    await page.waitForSelector('#view[data-rendered="true"][data-moving="false"]')
    if (world.survey?.continent) await page.click('#begin')
    const home = (await state(page)).zoom
    const probe = await page.evaluateHandle(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#view')!
      const atlas = document.getElementById('atlas')!
      const faults = new Set<string>()
      const timings: number[] = []
      const backing = [canvas.width, canvas.height]
      if (canvas.width < canvas.clientWidth || canvas.height < canvas.clientHeight)
        faults.add('Sub-native drawing buffer')
      let movingFrames = 0
      let wheel: { at: number; zoom?: string } | undefined
      window.addEventListener(
        'wheel',
        () => {
          wheel = { at: performance.now(), zoom: canvas.dataset.zoom }
        },
        { capture: true, passive: true },
      )
      // The renderer publishes data-zoom in its frame callback. Observe
      // that commit directly, without counting an extra frame of polling.
      new MutationObserver(() => {
        if (wheel && canvas.dataset.zoom !== wheel.zoom) {
          timings.push(performance.now() - wheel.at)
          wheel = undefined
        }
        if (canvas.width !== backing[0] || canvas.height !== backing[1])
          faults.add('Buffer resized during interaction')
        if (canvas.dataset.moving === 'true') movingFrames++
      }).observe(canvas, { attributes: true, attributeFilter: ['data-zoom'] })
      const frame = () => {
        if (!canvas.isConnected || document.querySelectorAll('canvas').length !== 1)
          faults.add('Canvas replaced or duplicated')
        for (const el of [atlas, canvas]) {
          const css = getComputedStyle(el)
          if (css.opacity !== '1' || css.display === 'none' || css.visibility !== 'visible')
            faults.add(el.id + ' faded or disappeared')
        }
        requestAnimationFrame(frame)
      }
      frame()
      return () => ({ faults: [...faults], timings, movingFrames })
    })
    if (mode === 'orbit') {
      await orbit(page)
      await page.keyboard.press('Home')
      await page.waitForFunction(
        () =>
          Number(document.querySelector('canvas')?.dataset.yaw) === 0 ||
          Number(document.querySelector('canvas')?.dataset.yaw) === 0.035,
      )
      await page.locator(pin).click()
      await page
        .locator(':is(button.primary, .region-links button)[data-enter="' + first.id + '"]')
        .click()
      await page.waitForSelector('#view[data-focus="' + first.id + '"]')
      await orbit(page)
      const connected = world.districts.find(
        (d) =>
          d.id !== first.id &&
          world.places.some(
            (p) =>
              p.id === d.id &&
              p.point &&
              anchor.point &&
              p.point[0] === anchor.point[0] &&
              p.point[1] === anchor.point[1],
          ),
      )
      if (connected && world.survey) {
        const original = await state(page)
        await page.selectOption('#stop', 'district:' + connected.id)
        await page.waitForSelector('#view[data-focus="' + connected.id + '"]')
        const lower = await state(page)
        assert.notEqual(lower.center, original.center)
        await page.selectOption('#stop', 'district:' + first.id)
        await page.waitForSelector('#view[data-focus="' + first.id + '"]')
        assert((await state(page)).loaded.includes(connected.id))
      }
    } else if (mode === 'touch') await pinch(page)
    else if (mode === 'desktop') await roundTrip(page, requests)
    else {
      await approach(page)
      assert(requests.includes(asset))
      assert(warnings.length, 'No status message after district download failed')
      assert(!(await state(page)).loaded.includes(first.id))
      await page.focus('#view')
      await page.keyboard.press('Home')
      await page.waitForSelector('#view[data-zoom][data-moving="false"]')
      await page.locator(pin).waitFor()
      await keyboard(page, home)
    }
    const { faults, timings, movingFrames } = await probe.evaluate((read) => read())
    assert.deepEqual(faults, [])
    assert.deepEqual(errors, [])
    if (mode === 'desktop') {
      assert(movingFrames > 0, 'Normal motion did not animate')
      assert(timings.length >= 6, 'Incomplete wheel timing samples')
      console.log(
        'Wheel event to first frame publishing a changed zoom (ms)',
        timings.map((t) => +t.toFixed(1)),
      )
    }
    console.log(mode, 'passed', requests)
  } catch (error) {
    console.error(
      mode,
      await page
        .locator('#view')
        .getAttribute('data-zoom', { timeout: 500 })
        .catch(() => null),
      requests,
      errors,
    )
    throw error
  } finally {
    await context.close()
  }
}

try {
  await run('orbit')
  await run('desktop')
  await run('touch')
  await run('missing')
} finally {
  await browser.close()
}
