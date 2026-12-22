function statusOf(error: unknown) {
  return error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0
}

// Cache the whole download/decode operation. A visit can promote queued work
// before dispatch. Once fetch starts, share it rather than downloading a second
// copy. Only a transient failure during that handoff warrants an immediate retry.
export function modelStore<T>(read: (id: string, priority: RequestPriority) => Promise<T>) {
  const entries = new Map<string, { task: Promise<T>; promote: () => void }>()
  function load(id: string, priority: RequestPriority = 'auto') {
    const current = entries.get(id)
    if (current) {
      if (priority !== 'low') current.promote()
      return current.task
    }

    let demanded = false
    const task = Promise.resolve().then(async () => {
      let level: RequestPriority = demanded ? 'high' : priority
      for (;;) {
        try {
          return await read(id, level)
        } catch (error) {
          const status = statusOf(error)
          if (
            level === 'low' &&
            demanded &&
            navigator.onLine !== false &&
            (!status || status === 408 || status >= 500)
          ) {
            level = 'high'
            continue
          }
          // Missing assets stay missing for this version of the atlas.
          if (status !== 404 && status !== 410) entries.delete(id)
          throw error
        }
      }
    })
    entries.set(id, {
      task,
      promote: () => {
        demanded = true
      },
    })
    return task
  }
  return Object.assign(load, {
    promote: (id: string) => entries.get(id)?.promote(),
    release: (id: string) => entries.delete(id),
  })
}

export function modelURL(id: string, revisions?: Record<string, string>) {
  const hash = Object.hasOwn(revisions ?? {}, id) ? revisions?.[id] : undefined
  return '/assets/' + id + '.glb' + (hash ? '?v=' + encodeURIComponent(hash) : '')
}

// Wait for both the network and the main thread. The initial delay gives the
// map and guide a head start. Each subsequent job includes decoding the mesh.
export function warmModels(jobs: (() => Promise<unknown>)[], busy: () => boolean) {
  if (!jobs.length) return
  const connection = (
    navigator as Navigator & {
      connection?: Partial<EventTarget> & { saveData?: boolean; effectiveType?: string }
    }
  ).connection
  let next = 0
  let active = false
  let timer: number | undefined
  let idle: number | undefined
  const allowed = () =>
    !document.hidden &&
    navigator.onLine !== false &&
    !connection?.saveData &&
    !connection?.effectiveType?.includes('2g')
  const occupied = () =>
    busy() ||
    Array.from(document.images ?? []).some((img) => img.fetchPriority === 'high' && !img.complete)

  function schedule(delay: number) {
    if (active || !allowed() || next === jobs.length) return
    timer = window.setTimeout(() => {
      timer = undefined
      if (!allowed()) return
      if (occupied()) return schedule(240)
      if (
        typeof window.requestIdleCallback === 'function' &&
        typeof window.cancelIdleCallback === 'function'
      )
        idle = window.requestIdleCallback(run, { timeout: 600 })
      else void run()
    }, delay)
  }
  async function run() {
    idle = undefined
    if (!allowed()) return
    if (occupied()) return schedule(240)
    active = true
    try {
      await jobs[next++]()
    } catch {
      // A speculative failure must not stop later jobs or replace the active UI.
    }
    active = false
    if (next === jobs.length) {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', resume)
      connection?.removeEventListener?.('change', resume)
    } else schedule(140)
  }
  function resume() {
    if (timer !== undefined) window.clearTimeout(timer)
    if (idle !== undefined) window.cancelIdleCallback(idle)
    timer = idle = undefined
    schedule(140)
  }
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', resume)
  connection?.addEventListener?.('change', resume)
  schedule(1150)
}
