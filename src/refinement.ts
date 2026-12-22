import { Box3, Vector3 } from 'three'

export type ModelLods = Record<
  string,
  {
    preview: string
    min: [number, number, number]
    max: [number, number, number]
  }
>

// Bounds come from the original mesh, not from its reduced skyline. A
// landmark can be well outside its district's origin, especially at sea.
export function layerBounds(lod: ModelLods[string], x: number, y: number, base: number) {
  const box = new Box3(new Vector3(...lod.min), new Vector3(...lod.max))
  const span = box.getSize(new Vector3())
  box.translate(new Vector3(x, base, -y))
  return {
    box,
    span: Math.max(span.x, span.y, span.z),
    reach: Math.min(1150, Math.max(265, 4.5 * Math.max(span.x, span.y, span.z))),
  }
}

// Nearest walls and the layer under the cursor win over a large skyline
// enclosing the whole view. Zoom out of range and unstarted work disappears.
export function rankLayer(
  bounds: ReturnType<typeof layerBounds>,
  eye: Vector3,
  aim: Vector3,
  visible: boolean,
  ownDistrict: boolean,
  radius: number,
) {
  const distance = bounds.box.distanceToPoint(eye)
  const focus = bounds.box.distanceToPoint(aim)
  const close = ownDistrict && radius < 300 && focus < 650
  if (!close && (!visible || distance > bounds.reach)) return Infinity
  return (
    (visible ? 0 : 1500) + (ownDistrict ? 0 : 450) + focus * 3 + distance * 0.5 + bounds.span * 0.45
  )
}

// Re-rank on camera updates, rather than appending to a FIFO during travel.
// Even a direct jump into a large district is limited to two full layers
// in flight. The caller supplies only work that hasn't completed yet.
export function refinementQueue(load: (id: string) => Promise<boolean>) {
  const active = new Set<string>()
  const failed = new Set<string>()
  let queued: string[] = []
  function fill() {
    while (active.size < 2 && queued.length) {
      const id = queued.shift()!
      if (active.has(id) || failed.has(id)) continue
      active.add(id)
      void load(id).then((ok) => {
        if (!ok) failed.add(id)
        active.delete(id)
        fill()
      })
    }
  }
  return {
    update(ids: string[]) {
      queued = ids.filter((id) => !active.has(id))
      fill()
    },
    retry() {
      failed.clear()
    },
  }
}
