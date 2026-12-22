import { article, credits, escape as e, list, matches, route } from './content.ts'
import { icon, compass } from './icons.ts'
import { makePins } from './pins.ts'
import type { World, Place, District } from './schema.ts'
import type { Viewer } from './viewer.ts'

function get<T extends HTMLElement = HTMLElement>(query: string) {
  return document.querySelector<T>(query)!
}
const button = (id: string, title: string, glyph: string, show = false) =>
  `<button id="${id}" title="${title}" aria-label="${title}">${icon(glyph)}${show ? '<span>' + title + '</span>' : ''}</button>`
const source = (w: World) =>
  `<a href="${e(w.source)}" target="_blank" rel="noopener">Source ${icon('out')}</a>`
async function start() {
  if (location.hash === '#index' || location.search.includes('read=1')) {
    document
      .querySelectorAll<HTMLAnchorElement>('#reading a[href^="/"]')
      .forEach((a) => (a.search = '?read=1'))
    get('#reading nav').insertAdjacentHTML(
      'afterbegin',
      '<a href="' + e(location.pathname) + '">3D view</a> · ',
    )
    return
  }
  const viewerModule = import('./viewer.ts')
  const w: World & { extras: string[] } = await fetch('/world.json').then((r) => r.json())
  const root = get('#atlas')
  root.innerHTML = `
 <canvas id="view" role="application" aria-label="3D map. Arrow keys move, plus and minus zoom, Home resets." tabindex="0"></canvas>
 <div id="shade"></div><nav id="pins" aria-label="Map locations"></nav>
 <header>
   <button id="brand" title="Return to the world map"><img src="/sun.svg" alt="" width="58" height="58"><span>Sunlit Atlas<small>${e(w.title)}</small></span></button>
   <div class="tools">
     <button id="search" class="glass" aria-label="Search places">${icon('search')}<span>Search places</span><kbd>/</kbd></button>
     <button id="browse" class="glass" aria-label="Atlas index">${icon('book')}<span>Atlas index</span></button>
   </div>
 </header>
 <aside id="panel" class="glass" aria-label="Atlas details" hidden>
   <div class="panel-top">${button('previous', 'Back', 'back')}<span id="section"></span>${button('share', 'Copy place link', 'link')}${button('close', 'Close panel', 'close')}</div>
   <div id="contents"></div>
 </aside>
 <div id="modes" role="group" aria-label="Map labels" class="glass">
   ${[
     ['region', 'Regions'],
     ['city', 'Cities'],
     ['landmark', 'Landmarks'],
   ]
     .map(
       ([key, title]) =>
         `<button data-mode="${key}" aria-pressed="${key === 'region'}">${icon(key)}${title}</button>`,
     )
     .join('')}
 </div>
 <div id="controls" role="group" aria-label="Camera controls">
   <button id="north" aria-label="Reset map orientation" title="Reset map orientation">${compass()}</button>
   <div class="glass">${button('plus', 'Zoom in', 'plus')}${button('minus', 'Zoom out', 'minus')}${button('reset', 'Reset view', 'reset')}</div>
   <div class="glass">${button('labels', 'Toggle labels', 'eye')}${button('tilt', 'Change perspective', 'layers')}</div>
 </div>
 <div id="visiting" class="glass" hidden></div>
 <footer id="foot">${button('about', w.private ? 'Unofficial fan project' : 'About', 'info', true)}<i></i>${source(w)}</footer>
 <div id="message" role="status">Charting ${e(w.title)}…</div>`
  const reading = get('#reading')
  const canvas = get<HTMLCanvasElement>('#view')
  const panel = get('#panel'),
    contents = get('#contents'),
    labels = get('#pins'),
    visit = get('#visiting')
  const pins = makePins(labels, w)
  let viewer: Viewer | undefined,
    selected: Place | undefined,
    district: District | undefined,
    mode = 'region',
    labelsVisible = true
  let loading = false
  let timer: number,
    previous = 'home',
    state = 'home',
    lastIndex = '',
    lastGroup = ''
  function notify(text = '') {
    clearTimeout(timer)
    get('#message').textContent = text
    timer = window.setTimeout(() => (get('#message').textContent = ''), 3500)
  }
  function cancel() {
    viewer?.cancel()
    if (loading) notify()
    loading = false
  }
  function show(kind: string, title: string, html: string) {
    cancel()
    viewer?.draw()
    previous = state
    state = kind
    panel.hidden = false
    get('#section').textContent = title
    get('#share').hidden = kind !== 'place'
    get('#previous').hidden = kind !== 'place' || (previous !== 'index' && !selected?.region)
    contents.innerHTML = html
    contents.scrollTop = 0
    panel.dataset.kind = kind
    get('#close').focus({ preventScroll: true })
  }
  function hide() {
    if (!panel.hidden) canvas.focus({ preventScroll: true })
    panel.hidden = true
    viewer?.draw()
    state = 'home'
  }
  function index(term = '', group = '') {
    show(
      'index',
      'Atlas index',
      `
    <label class="find">${icon('search')}<input type="search" aria-label="Find a place" placeholder="Search names and aliases" value="${e(term)}"></label>
    <div class="filters"><select aria-label="Type of place">${['', 'region', 'city', 'district', 'landmark', 'realm'].map((t) => `<option value="${t}">${t ? t[0].toUpperCase() + t.slice(1) : 'All places'}</option>`).join('')}</select><span id="count" aria-live="polite"></span></div>
    <div id="results"></div>`,
    )
    const input = get<HTMLInputElement>('.find input'),
      filter = get<HTMLSelectElement>('.filters select')
    filter.value = group
    function update() {
      lastIndex = input.value
      lastGroup = filter.value
      const results = matches(w.places, lastIndex, lastGroup)
      get('#count').textContent = results.length + ' of ' + w.places.length
      get('#results').innerHTML =
        (!lastIndex && !lastGroup
          ? w.districts
              .map(
                (d) =>
                  `<button class="primary" data-enter="${d.id}">${icon('box')} Visit ${e(find(d.id)!.name)} in 3D ${icon('next')}</button>`,
              )
              .join('')
          : '') +
        (results.length
          ? list(results)
          : '<p>No matching places. Try a shorter name or another type.</p>')
    }
    input.oninput = filter.onchange = update
    input.onkeydown = (ev) => {
      if (ev.key === 'Enter') get<HTMLAnchorElement>('#results a')?.click()
    }
    update()
    input.focus()
  }
  function about() {
    show(
      'about',
      'Field guide',
      `<article><h1>Sunlit Atlas</h1>
   <p class="lead">${w.places.length} entries in ${e(w.title)}. ${w.places.filter((p) => p.point).length} have map positions. You can find every entry in the index.</p>
   <h2>Exploring</h2><p>Drag to pan. Pinch, scroll or double-click to zoom. Select a name to read its story. Inside a district, drag to orbit and use two fingers or Shift and drag to pan.</p>
   <p>Use arrow keys to pan, + and − to zoom, Home to reset, / to search and Escape to go back. In a district, Q and E rotate.</p>
   <p><a href="${e(location.pathname)}?read=1">Open the text edition ${icon('next')}</a></p>
   <h2>Credits and terms</h2>${credits(w)}</article>`,
    )
  }
  const find = (id: string) => w.places.find((p) => p.id === id)
  function chooseMode(value: string) {
    mode = value
    pins.group(value)
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    toggleLabels(true)
  }
  function toggleLabels(show: boolean) {
    labelsVisible = show
    labels.hidden = !show
    get('#labels').innerHTML = icon(show ? 'eye' : 'hide')
    get('#labels').setAttribute('aria-pressed', String(show))
    viewer?.draw()
  }
  async function navigate(p?: Place, inside = false, push = true) {
    cancel()
    if (inside && !viewer) {
      notify('Loading the map…')
      return
    }
    const next = inside ? w.districts.find((d) => d.id === p?.id) : undefined
    if (next || district) {
      if (next) {
        loading = true
        notify('Opening district…')
      }
      try {
        if (!(await viewer?.setDistrict(next))) return
      } catch {
        if (loading) {
          loading = false
          notify('District unavailable. You can still read this entry.')
          if (!push && p) history.replaceState(null, '', route(p))
          await navigate(p, false, push)
        }
        return
      }
      loading = false
      notify()
    }
    selected = p
    district = next
    const url = (p ? route(p) : '/') + (district ? '?visit=1' : '')
    if (push && url !== location.pathname + location.search) history.pushState(null, '', url)
    document.title = (p ? p.name + ' · ' : '') + w.title + ' · Sunlit Atlas'
    root.classList.toggle('district', !!district)
    visit.hidden = !district
    pins.select(p?.id || '', district)
    if (district && p) {
      hide()
      visit.innerHTML = `${button('leave', 'Back to map', 'back', true)}${button('left', 'Rotate left', 'left')}<select id="stop" aria-label="District viewpoint"><option value="">${e(p.name)} · Overview</option>${district.stops.map((s, i) => `<option value="${i}">${e(s.name)}</option>`).join('')}</select>${button('right', 'Rotate right', 'right')}`
      visit.title = district.description
      get<HTMLSelectElement>('#stop').onchange = (ev) => {
        const value = (ev.currentTarget as HTMLSelectElement).value
        if (!value) {
          viewer?.reset()
          return
        }
        const [x, y, z] = district!.stops[Number(value)].point
        viewer?.focus([x, y], 2.65, z)
      }
      notify('Drag to orbit · Choose a viewpoint below')
    } else if (p) {
      show('place', 'Place guide', article(w, p))
      if (p.point) viewer?.focus(p.point, p.kind === 'region' ? 2.5 : 5.2)
      else viewer?.draw()
    } else {
      hide()
      viewer?.reset()
    }
  }
  function follow() {
    return navigate(
      find(location.pathname.split('/')[2]),
      new URLSearchParams(location.search).has('visit'),
      false,
    )
  }
  function close() {
    cancel()
    if (state === 'place' || (state === 'home' && district))
      void navigate(district ? selected : undefined)
    else if (selected && !district) void navigate(selected)
    else hide()
  }
  function reset() {
    const stop = get<HTMLSelectElement>('#stop')
    if (stop) stop.value = ''
    viewer?.reset()
  }
  const actions: Record<string, () => void> = {
    brand: () => {
      chooseMode('region')
      void navigate()
    },
    browse: () => (state === 'index' ? close() : index()),
    search: () => index(),
    about,
    close,
    leave: () => navigate(selected),
    previous: () =>
      previous === 'index' ? index(lastIndex, lastGroup) : navigate(find(selected?.region || '')),
    plus: () => viewer?.zoom(1.48),
    minus: () => viewer?.zoom(1 / 1.48),
    reset,
    north: reset,
    tilt: () => viewer?.turn(0),
    labels: () => toggleLabels(!labelsVisible),
    left: () => viewer?.turn(-0.48),
    right: () => viewer?.turn(0.48),
    share: async () => {
      try {
        await navigator.clipboard.writeText(location.href)
        notify('Link copied')
      } catch {
        window.prompt('Copy place link', location.href)
      }
    },
  }
  root.onclick = (ev) => {
    const el = (ev.target as Element).closest<HTMLElement>('a,button')
    if (!el) return
    if (
      el instanceof HTMLAnchorElement &&
      el.pathname.startsWith('/places/') &&
      el.origin === location.origin &&
      !el.search &&
      !ev.ctrlKey &&
      !ev.metaKey &&
      !ev.shiftKey
    ) {
      ev.preventDefault()
      void navigate(find(el.pathname.split('/')[2]))
    } else if (el.dataset.mode) chooseMode(el.dataset.mode)
    else if (el.dataset.enter) void navigate(find(el.dataset.enter), true)
    else actions[el.id]?.()
  }
  window.onpopstate = follow
  window.onkeydown = (ev) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return
    if (ev.key === 'Escape') {
      close()
      return
    }
    if (ev.target instanceof Element && ev.target.matches('input,select,textarea')) return
    if (ev.key === '/') {
      ev.preventDefault()
      index()
      return
    }
    if (!panel.hidden && ev.target instanceof Node && panel.contains(ev.target)) return
    const keys: Record<string, () => void> = {
      '+': actions.plus,
      '=': actions.plus,
      '-': actions.minus,
      Home: actions.reset,
      ArrowLeft: () => viewer?.shift(74, 0),
      ArrowRight: () => viewer?.shift(-74, 0),
      ArrowUp: () => viewer?.shift(0, 74),
      ArrowDown: () => viewer?.shift(0, -74),
    }
    if (district) {
      keys.q = actions.left
      keys.e = actions.right
    }
    if (keys[ev.key]) {
      ev.preventDefault()
      keys[ev.key]()
    }
  }
  toggleLabels(true)
  reading.hidden = true
  root.hidden = false
  try {
    viewer = await (await viewerModule).makeView(canvas, w, pins.overlay, notify)
    notify()
    if (location.pathname !== '/') await follow()
  } catch (err) {
    console.error(err)
    root.hidden = true
    reading.hidden = false
    window.onkeydown = null
    window.onpopstate = null
    reading.insertAdjacentHTML(
      'afterbegin',
      '<p role="status">3D view unavailable. Browse the text edition below.</p>',
    )
  }
}
start().catch(console.error)
