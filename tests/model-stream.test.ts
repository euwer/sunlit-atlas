import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { modelStore, modelURL, warmModels } from '../src/model-stream.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const task = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { task, resolve, reject }
}

test('simultaneous visits promote a queued mesh and share its decoded instance', async () => {
  const calls: string[] = []
  const asset = modelStore(async (id, priority) => {
    calls.push(id + ':' + priority)
    return { id }
  })
  asset.promote('absent')
  const warm = asset('port', 'low')
  assert.equal(asset('port'), warm)
  const scene = await warm
  assert.equal(await asset('port', 'high'), scene)
  assert.deepEqual(calls, ['port:high'])
})

test('an interrupted warm read retries once for a waiting visit and never duplicates an active read', async () => {
  const first = deferred<string>()
  const calls: RequestPriority[] = []
  const asset = modelStore(async (id, priority) => {
    calls.push(priority)
    if (calls.length === 1) return first.task
    return id
  })
  const warm = asset('port', 'low')
  await Promise.resolve()
  asset.promote('port')
  asset.promote('port')
  assert.deepEqual(calls, ['low'])
  first.reject(Object.assign(Error('unavailable'), { status: 503 }))
  assert.equal(await warm, 'port')
  assert.equal(asset('port'), warm)
  assert.deepEqual(calls, ['low', 'high'])
})

test('an unsuccessful handoff is bounded and later explicit demand can recover', async () => {
  const calls: RequestPriority[] = []
  const asset = modelStore(async (id, priority) => {
    calls.push(priority)
    if (calls.length < 3) throw Error('connection reset')
    return id
  })
  const warm = asset('port', 'low')
  await Promise.resolve()
  assert.equal(asset('port', 'high'), warm)
  await assert.rejects(warm, /connection reset/)
  assert.deepEqual(calls, ['low', 'high'])
  assert.equal(await asset('port'), 'port')
  assert.equal(calls.length, 3)
})

test('background failures are evicted, while a definitive missing file stays cached', async () => {
  const calls: string[] = []
  const asset = modelStore(async (id) => {
    calls.push(id)
    if (id === 'missing') throw Object.assign(Error('missing'), { status: 404 })
    if (calls.length === 1) throw Error('temporary')
    return id
  })
  await assert.rejects(asset('terrain', 'low'), /temporary/)
  assert.equal(await asset('terrain'), 'terrain')
  const missing = asset('missing', 'low')
  await Promise.resolve()
  asset.promote('missing')
  await assert.rejects(missing, /missing/)
  await assert.rejects(asset('missing'), /missing/)
  assert.deepEqual(calls, ['terrain', 'terrain', 'missing'])
})

test('only changed revisions invalidate a mesh URL, and an unversioned pack keeps its original path', () => {
  assert.equal(modelURL('port'), '/assets/port.glb')
  assert.equal(modelURL('port', { town: 'abc' }), '/assets/port.glb')
  assert.equal(modelURL('port', { port: 'abc' }), '/assets/port.glb?v=abc')
  assert.notEqual(modelURL('port', { port: 'abc' }), modelURL('port', { port: 'xyz' }))
  assert.equal(modelURL('port', { port: 'a&b' }), '/assets/port.glb?v=a%26b')
})

// Run one queued browser callback at a time, independent of host timing.
function browser(t: TestContext, idle = true) {
  const callbacks = new Map<number, () => void>()
  let key = 0
  function enqueue(run: () => void) {
    callbacks.set(++key, run)
    return key
  }
  const cancel = (id: number) => callbacks.delete(id)
  const connection = Object.assign(new EventTarget(), { effectiveType: '4g', saveData: false })
  const navigator = { onLine: true, connection }
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    images: [] as { fetchPriority: string; complete: boolean }[],
  })
  const window = Object.assign(
    new EventTarget(),
    { setTimeout: enqueue, clearTimeout: cancel },
    idle ? { requestIdleCallback: enqueue, cancelIdleCallback: cancel } : {},
  )
  for (const [name, value] of Object.entries({ window, document, navigator })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  function step() {
    assert.equal(callbacks.size, 1, 'expected one queued callback')
    const [id, run] = [...callbacks][0]
    callbacks.delete(id)
    run()
  }
  function hide(hidden: boolean) {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return { navigator, window, document, connection, step, hide, queued: () => callbacks.size }
}

test('hidden and offline tabs have no polling, including when suspended between timer and idle', async (t) => {
  const b = browser(t)
  let calls = 0
  b.hide(true)
  warmModels([async () => calls++], () => false)
  assert.equal(b.queued(), 0)
  b.hide(false)
  b.step()
  b.hide(true)
  assert.equal(b.queued(), 0)
  b.hide(false)
  b.navigator.onLine = false
  b.window.dispatchEvent(new Event('offline'))
  assert.equal(b.queued(), 0)
  b.navigator.onLine = true
  b.window.dispatchEvent(new Event('online'))
  b.step()
  b.step()
  await Promise.resolve()
  assert.equal(calls, 1)
  b.hide(false)
  assert.equal(b.queued(), 0)
})

test('only one decode runs, even across a visibility change and rejected warmup', async (t) => {
  const b = browser(t)
  const first = deferred<void>()
  let done = false
  warmModels(
    [
      () => first.task,
      async () => {
        done = true
      },
    ],
    () => false,
  )
  b.step()
  b.step()
  b.hide(true)
  b.hide(false)
  assert.equal(b.queued(), 0)
  first.reject(Error('load failed'))
  await Promise.resolve()
  b.step()
  b.step()
  assert.equal(done, true)
  await Promise.resolve()
  assert.equal(b.queued(), 0)
})

test('high priority images and movement preempt work, including motion beginning during the idle wait', async (t) => {
  const b = browser(t)
  let moving = false,
    calls = 0
  b.document.images.push({ fetchPriority: 'high', complete: false })
  warmModels([async () => calls++], () => moving)
  b.step()
  b.document.images[0].complete = true
  b.step()
  moving = true
  b.step()
  assert.equal(calls, 0)
  moving = false
  b.step()
  b.step()
  assert.equal(calls, 1)
  await Promise.resolve()
  assert.equal(b.queued(), 0)
})

test('data saver and slow networks suspend warming, including the timer-only fallback', async (t) => {
  const b = browser(t, false)
  let calls = 0
  b.connection.saveData = true
  warmModels([async () => calls++], () => false)
  assert.equal(b.queued(), 0)
  b.connection.saveData = false
  b.connection.effectiveType = 'slow-2g'
  b.connection.dispatchEvent(new Event('change'))
  assert.equal(b.queued(), 0)
  b.connection.effectiveType = '4g'
  b.connection.dispatchEvent(new Event('change'))
  b.step()
  assert.equal(calls, 1)
  await Promise.resolve()
  assert.equal(b.queued(), 0)
})

test('a visit joining an offline failure waits for explicit retry after reconnection', async (t) => {
  const b = browser(t)
  const calls: RequestPriority[] = []
  const asset = modelStore(async (id, priority) => {
    calls.push(priority)
    if (!b.navigator.onLine) throw Error('offline')
    return id
  })
  const warm = asset('bay', 'low')
  b.navigator.onLine = false
  await Promise.resolve()
  asset.promote('bay')
  await assert.rejects(warm, /offline/)
  assert.deepEqual(calls, ['low'])
  b.navigator.onLine = true
  assert.equal(await asset('bay'), 'bay')
  assert.deepEqual(calls, ['low', 'auto'])
})

test('a plain connection hint without event methods respects data saver', async (t) => {
  const b = browser(t, false)
  const hint = { saveData: true }
  Object.assign(b.navigator, { connection: hint })
  let calls = 0
  warmModels([async () => calls++], () => false)
  assert.equal(b.queued(), 0)
  hint.saveData = false
  b.window.dispatchEvent(new Event('online'))
  b.step()
  await Promise.resolve()
  assert.equal(calls, 1)
  assert.equal(b.queued(), 0)
})
