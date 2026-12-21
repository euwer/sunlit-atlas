import {
  BookOpen,
  Search,
  Plus,
  Minus,
  Maximize2,
  Layers,
  Eye,
  EyeOff,
  X,
  ArrowLeft,
  ArrowUpRight,
  Sun,
  Anchor,
  Castle,
  TreePine,
  Flower2,
  Snowflake,
  Swords,
  Mountain,
  MoonStar,
  Cog,
  FlaskConical,
  Landmark,
  Map,
  Building2,
  Compass,
  Info,
  ChevronRight,
  Link2,
  RotateCcw,
  RotateCw,
  Box,
  BookText,
  type IconNode,
} from 'lucide'

const icons: Record<string, IconNode> = {
  book: BookOpen,
  search: Search,
  plus: Plus,
  minus: Minus,
  reset: Maximize2,
  layers: Layers,
  eye: Eye,
  hide: EyeOff,
  close: X,
  back: ArrowLeft,
  out: ArrowUpRight,
  sun: Sun,
  anchor: Anchor,
  castle: Castle,
  tree: TreePine,
  flower: Flower2,
  snow: Snowflake,
  sword: Swords,
  mountain: Mountain,
  moon: MoonStar,
  gear: Cog,
  flask: FlaskConical,
  landmark: Landmark,
  region: Map,
  city: Building2,
  compass: Compass,
  info: Info,
  next: ChevronRight,
  link: Link2,
  left: RotateCcw,
  right: RotateCw,
  box: Box,
  read: BookText,
}
export function icon(name: string) {
  const data = icons[name] ?? icons.compass
  return (
    '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    data
      .map(
        ([tag, props]) =>
          '<' +
          tag +
          ' ' +
          Object.entries(props)
            .map(([k, v]) => k + '="' + v + '"')
            .join(' ') +
          '/>',
      )
      .join('') +
    '</svg>'
  )
}
export function compass() {
  const marks = Array.from(
    { length: 72 },
    (_, i) => `<path d="M50 12v${i % 9 ? (i % 3 ? 2 : 4) : 7}" transform="rotate(${i * 5} 50 50)"/>`,
  ).join('')
  const points = Array.from(
    { length: 8 },
    (_, i) =>
      `<g transform="rotate(${i * 45} 50 50) translate(50 50) scale(${i % 2 ? 0.54 : 1})"><path d="M0 -34 -5 0 0 0Z" fill="#fae1a8"/><path d="M0 -34 5 0 0 0Z" fill="#74563a"/></g>`,
  ).join('')
  return `<svg aria-hidden="true" viewBox="0 -6 100 106" stroke="currentColor" stroke-width=".75" fill="none"><text x="50" y="6" fill="currentColor" stroke="none" font-size="12" text-anchor="middle">N</text><circle cx="50" cy="50" r="40"/><circle cx="50" cy="50" r="32" opacity=".6"/><circle cx="50" cy="50" r="20" opacity=".7"/>${marks}${points}<circle cx="50" cy="50" r="5" fill="#122d35"/><circle cx="50" cy="50" r="2" fill="#ffe4ae"/></svg>`
}
