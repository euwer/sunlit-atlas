import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import type { World } from '../src/schema.ts'

const url = process.env.TEST_URL || 'http://127.0.0.1:3000'
const w = (await (await fetch(url + '/world.json')).json()) as World
const district = w.districts[0]
const hero = w.places.find((p) => p.id === district.id)!
const path = '/places/' + hero.id + '/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const errors: string[] = []
async function audit(page: Page, step: string) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of report.violations)
    errors.push([step, v.id, v.nodes[0].target, v.nodes[0].failureSummary].join(' '))
  console.log(
    step,
    report.passes.length,
    'passing rules',
    report.violations.map((v) => v.id),
  )
}
async function test(mobile: boolean) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: 'reduce',
  })
  const p = await context.newPage()
  p.setDefaultTimeout(25000)
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-800))
  })
  const assets: string[] = []
  p.on('request', (req) => {
    if (req.url().endsWith('.glb')) assets.push(req.url().split('/').pop()!)
  })
  await p.goto(url)
  await p.waitForSelector('canvas[data-rendered]')
  const first = await p.evaluate(() => ({
    timeMs: Math.round(performance.now()),
    bytes: performance
      .getEntriesByType('resource')
      .reduce((n, r) => n + (r as PerformanceResourceTiming).transferSize, 0),
  }))
  console.log(mobile ? 'touch' : 'desktop', first, assets)
  assert(assets.includes('relief.glb') && !assets.includes(district.id + '.glb'))
  assert(first.bytes <= 4.5e6, 'Initial transfer over budget')
  if (mobile) {
    const session = await context.newCDPSession(p)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dx: number) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd'
            ? []
            : [
                { x: 170 - dx, y: 304, id: 1 },
                { x: 170 + dx, y: 304, id: 2 },
              ],
      })
    const before = Number(await p.getAttribute('#view', 'data-zoom'))
    await touch('touchStart', 42)
    await touch('touchMove', 83)
    await touch('touchEnd', 0)
    await p.waitForFunction(
      (value) => Number(document.querySelector('canvas')?.dataset.zoom) > value,
      before,
    )
    assert(!assets.includes('detail.glb'))
    await p.tap('#browse')
  } else {
    await audit(p, 'overview')
    const timings = await p.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => setTimeout(resolve, 300))
      const times: number[] = []
      for (let i = 0; i < 16; i++) {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, key: i % 2 ? 'ArrowLeft' : 'ArrowRight' }),
        )
        await new Promise<number>((resolve) => requestAnimationFrame(resolve))
        times.push(performance.now())
      }
      return times.slice(1).map((t, i) => Math.round(t - times[i]))
    })
    console.log('Pan intervals (ms)', timings, 'median', timings.slice().sort((a, b) => a - b)[7])
    const firstPin = p.locator('#pins .major:visible').first()
    const anchor = await firstPin.getAttribute('href')
    const bounds = await firstPin.boundingBox()
    assert(bounds && anchor)
    const center = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2]
    await p.mouse.move(center[0], center[1])
    await p.mouse.down()
    await p.mouse.move(center[0] + 35, center[1] + 15, { steps: 2 })
    await p.mouse.up()
    assert.equal(p.url(), url + '/', 'Dragging a label must not open it')
    await firstPin.click()
    await p.waitForURL(url + anchor)
    await p.click('#close')
    await p.waitForURL(url + '/')
    await p.click('#plus')
    await p.waitForFunction(() => Number(document.querySelector('canvas')?.dataset.zoom) > 1)
    await p.keyboard.press('Home')
    await p.click('[data-mode=city]')
    assert.equal(await p.getAttribute('[data-mode=city]', 'aria-pressed'), 'true')
    await p.keyboard.press('/')
  }
  await p.fill('input[type=search]', hero.aliases[0] || hero.name)
  await p.locator('#results a[href="' + path + '"]').click()
  await p.waitForURL(url + path)
  assert.equal(await p.textContent('#contents h1'), hero.name)
  await audit(p, mobile ? 'phone place' : 'desktop place')
  if (!mobile) {
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    const pattern = '**/assets/' + district.id + '.glb'
    await p.route(
      pattern,
      async (route) => {
        await blocked
        await route.continue()
      },
      { times: 1 },
    )
    const started = p.waitForRequest(pattern)
    await p.click('#contents [data-enter]')
    await started
    await p.keyboard.press('Escape')
    await p.waitForURL(url + '/')
    const received = p.waitForResponse(pattern)
    release()
    await received
    await p.waitForTimeout(300)
    assert.equal(p.url(), url + '/', 'Cancelled visit must not take over navigation')
    await p.goBack()
    await p.waitForURL(url + path)
  }
  await p.click('#contents [data-enter]')
  await p.waitForURL(url + path + '?visit=1')
  await p.selectOption('#stop', '0')
  await p.click('#right')
  await p.click('#reset')
  assert.equal(await p.inputValue('#stop'), '')
  assert(assets.includes(district.id + '.glb'))
  if (!mobile) await audit(p, 'district')
  await p.goBack()
  await p.waitForSelector('#contents article')
  await p.keyboard.press('Escape')
  await p.waitForURL(url + '/')
  await p.click('#about')
  await p.click('#contents a[href*="read=1"]')
  await p.waitForSelector('#reading:visible')
  assert.equal(await p.locator('#reading .row').count(), w.places.length)
  await context.close()
}
try {
  await test(false)
  await test(true)
  const text = await browser.newPage({ javaScriptEnabled: false })
  await text.goto(url + path)
  assert.equal(await text.textContent('#reading h1'), hero.name)
  assert.equal((await text.locator('#reading .row').count()) >= w.places.length, true)
  await text.close()
  const fallback = await browser.newPage()
  await fallback.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await fallback.goto(url + path)
  await fallback.waitForSelector('#reading [role=status]')
  assert.equal(await fallback.textContent('#reading h1'), hero.name)
  assert.deepEqual(errors, [])
  console.log('Passed desktop, touch, keyboard, history, text-only and WebGL fallback checks.')
} finally {
  await browser.close()
}
