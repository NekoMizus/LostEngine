// All coordinates are native pixels, relative to the top right panel of a 765 × 503 client.
export const hudPanel = { left: 516, width: 249, height: 160, cx: 132, cy: 84, radius: 92 }
export const hudFile = 'scripts/general/configs/hud.json'
export const hudPreferences = 'scripts/general/configs/hud_prefs.varp'
export const hudData = 'data/hud.json'
export const maxOrbs = 16
export const maxActions = 8
export const hudStats = [
  'attack',
  'defence',
  'strength',
  'hitpoints',
  'ranged',
  'prayer',
  'magic',
  'cooking',
  'woodcutting',
  'fletching',
  'fishing',
  'firemaking',
  'crafting',
  'smithing',
  'mining',
  'herblore',
  'agility',
  'thieving',
  'runecraft',
]
export type HudMetric = 'run' | 'special' | `${'stat' | 'base' | 'varp' | 'varbit'}:${string}`
export type HudAction = { id: number; label: string } & (
  { kind: 'run' | 'prayers' | 'special' } | { kind: 'script'; procedure: string }
)
export type HudIcon = { symbol: string; frame: number }
export type HudOrb = {
  id: string
  name: string
  tooltip: string
  x: number
  y: number
  size: number
  icon: HudIcon | null
  metric: HudMetric | null
  maximum: HudMetric | number
  meter: boolean
  number: 'value' | 'percent' | 'hidden'
  low: number
  fill: string
  border: string
  background: string
  active: string
  actions: HudAction[]
  primary: number
  selectable: boolean
}
export type HudDesign = { version: 1; orbs: HudOrb[] }
export type Prayer = {
  name: string
  symbol: string
  row: string
  level: number
  members: boolean
  conflicts: number
}
export type HudImage = { width: number; height: number; pixels: number[] }
export type PackedHud = HudDesign & { icons: Record<string, HudImage>; prayers: Prayer[] }
// The player view only needs to know whether an orb has a metric. Binding
// names, procedure targets and prayer table IDs stay on the server.
export type OrbView = Omit<HudOrb, 'metric' | 'maximum' | 'primary' | 'actions'> & {
  metric: HudMetric | null | boolean
  actions: Pick<HudAction, 'id' | 'kind' | 'label'>[]
}
export type HudView = {
  orbs: OrbView[]
  prayers: Omit<Prayer, 'row' | 'symbol'>[]
  icons: PackedHud['icons']
}
export function hudView({ orbs, prayers, icons }: PackedHud): HudView {
  return {
    icons,
    prayers: prayers.map(({ symbol, row, ...prayer }) => prayer),
    orbs: orbs.map(({ metric, maximum, primary, actions, ...orb }) => ({
      ...orb,
      metric: !!metric,
      actions: actions.map(({ id, kind, label }) => ({ id, kind, label })),
    })),
  }
}

export type OrbState = { value: number; maximum: number; primary: number; prayers: number; active: boolean }
export type HudState = { orbs: OrbState[]; prayerLevel: number; members: boolean; enabled: boolean }
export type HudRequest = { orb: string } & (
  { kind: 'use'; action?: number } | { kind: 'default'; action: number } | { kind: 'prayers'; mask: number }
)
export const hudProc = /^hud_[a-z][a-z0-9_]{0,35}$/
export const prefName = (orb: HudOrb, kind: 'prayers' | 'default') => 'hud_' + orb.id + '_' + kind
export const hasPrayers = (orb: OrbView) => orb.actions.some((a) => a.kind === 'prayers')
export const iconKey = (icon: HudIcon) => icon.symbol + ',' + icon.frame
export const numbered = (orb: OrbView) => !!orb.metric && orb.number !== 'hidden'
export const plaque = (orb: OrbView) => (numbered(orb) ? (orb.number === 'percent' ? 30 : 24) : 0)

export function orbBounds(orb: OrbView) {
  const r = orb.size / 2
  const left = orb.x < hudPanel.cx ? plaque(orb) : 0
  return {
    x: Math.floor(orb.x - r) - left,
    y: Math.floor(orb.y - r),
    width: orb.size + plaque(orb),
    height: orb.size,
    center: r + left,
  }
}

export function orbLimits(orb: HudOrb) {
  const r = orb.size / 2
  const pad = plaque(orb)
  return {
    minX: Math.ceil(r) + pad,
    maxX: hudPanel.width - Math.floor(r) - pad,
    minY: Math.ceil(r),
    maxY: hudPanel.height - Math.floor(r),
  }
}

export function positionOrb(orb: HudOrb, x: number, y: number, snap = false) {
  const { cx, cy, radius } = hudPanel
  const { minX, maxX, minY, maxY } = orbLimits(orb)
  if (snap) {
    // Constrain the projected angle so the number and rim both fit in the panel.
    const dx = x - cx,
      dy = y - cy
    const w = dx < 0 ? cx - minX : maxX - cx,
      h = dy < 0 ? cy - minY : maxY - cy
    const r = Math.min(radius, Math.hypot(w, h))
    const angle = Math.max(
      Math.acos(Math.min(1, w / r)),
      Math.min(Math.asin(Math.min(1, h / r)), Math.atan2(Math.abs(dy), Math.abs(dx))),
    )
    x = cx + (dx < 0 ? -1 : 1) * r * Math.cos(angle)
    y = cy + (dy < 0 ? -1 : 1) * r * Math.sin(angle)
  }
  return {
    ...orb,
    x: Math.max(minX, Math.min(maxX, Math.round(x))),
    y: Math.max(minY, Math.min(maxY, Math.round(y))),
  }
}
export function meterRatio(value: number, maximum: number) {
  return maximum > 0 ? Math.min(1, Math.max(0, value / maximum)) : 0
}

export function defaultMaximum(metric: HudMetric | null): HudMetric | number {
  return metric?.startsWith('stat:') ? `base:${metric.slice(5)}` : 100
}

export function starterHud(): HudDesign {
  function orb(
    id: string,
    name: string,
    x: number,
    y: number,
    metric: HudMetric,
    fill: string,
    frame: number,
    action?: HudAction,
  ): HudOrb {
    return {
      id,
      name,
      tooltip: '',
      x,
      y,
      size: 28,
      icon: { symbol: id === 'prayer' ? 'sideicons' : 'staticons', frame },
      metric,
      maximum: defaultMaximum(metric),
      meter: true,
      number: 'value',
      low: 20,
      fill,
      border: '#b79c72',
      background: '#211e1b',
      active: '#ffe486',
      actions: action ? [action] : [],
      primary: action?.id ?? 0,
      selectable: false,
    }
  }
  return {
    version: 1,
    orbs: [
      orb('hp', 'Hitpoints', 46, 52, 'stat:hitpoints', '#c1372b', 6),
      orb('prayer', 'Prayer', 40, 83, 'stat:prayer', '#38a0bc', 5, {
        id: 1,
        label: 'Toggle quick prayers',
        kind: 'prayers',
      }),
      orb('run', 'Run energy', 45, 114, 'run', '#ddad28', 7, { id: 1, label: 'Toggle run', kind: 'run' }),
      orb('special', 'Special attack', 63, 145, 'special', '#41954b', 0, {
        id: 1,
        label: 'Use special attack',
        kind: 'special',
      }),
    ],
  }
}

function record(value: unknown, keys: string) {
  const allowed = keys.split(' ')
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k)) ||
    allowed.some((k) => !Object.hasOwn(value, k))
  )
    throw Error('Invalid HUD fields. Expected ' + keys + '.')
}
function integer(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max
}
const orbId = /^[a-z][a-z0-9_]{0,19}$/

export function isHudRequest(value: unknown): value is HudRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { kind, orb, action, mask } = value as Record<string, unknown>
  if (typeof orb !== 'string' || !orbId.test(orb)) return false
  const fields = Object.keys(value).length
  if (kind === 'use' && fields === 2) return true
  if (fields !== 3) return false
  if (kind === 'prayers') return typeof mask === 'number' && integer(mask, 0, 0x3fffffff)
  return (
    (kind === 'use' || kind === 'default') &&
    typeof action === 'number' &&
    integer(action, kind === 'use' ? 1 : 0, 2147483647)
  )
}

function label(text: string, length: number, empty = false) {
  return (
    typeof text === 'string' &&
    (empty || !!text.trim()) &&
    text.length <= length &&
    !/[\x00-\x1f\x7f]/.test(text)
  )
}
function metric(value: HudMetric) {
  if (value === 'run' || value === 'special') return
  if (typeof value !== 'string' || !/^(stat|base|varp|varbit):[A-Za-z0-9_]{1,120}$/.test(value))
    throw Error('Select a HUD metric.')
  const [kind, name] = value.split(':')
  if ((kind === 'stat' || kind === 'base') && !hudStats.includes(name)) throw Error('Unknown stat ' + name)
}

// Check both renderer input and hand-edited project data before resolving symbols.
export function validateHud(design: HudDesign) {
  record(design, 'version orbs')
  if (design.version !== 1 || !Array.isArray(design.orbs) || design.orbs.length > maxOrbs)
    throw Error('Expected a version 1 HUD with at most ' + maxOrbs + ' orbs.')
  const ids = new Set<string>()
  for (const o of design.orbs) {
    record(
      o,
      'id name tooltip x y size icon metric maximum meter number low fill border background active actions primary selectable',
    )
    if (typeof o.id !== 'string' || !orbId.test(o.id) || ids.has(o.id))
      throw Error('Use unique orb identifiers.')
    ids.add(o.id)
    if (!label(o.name, 32) || !label(o.tooltip, 96, true))
      throw Error('Enter a name (1–32 characters) and an optional tooltip (up to 96).')
    const fail = (message: string) => {
      throw Error(o.name + ' · ' + message)
    }
    if (!integer(o.size, 20, 48)) fail('Choose a diameter from 20 to 48.')
    const b = orbBounds(o)
    if (
      !integer(o.x, 0, hudPanel.width) ||
      !integer(o.y, 0, hudPanel.height) ||
      b.x < 0 ||
      b.y < 0 ||
      b.x + b.width > hudPanel.width ||
      b.y + b.height > hudPanel.height
    )
      fail('Keep the whole orb inside the minimap panel.')
    if (o.icon !== null) {
      record(o.icon, 'symbol frame')
      if (
        typeof o.icon.symbol !== 'string' ||
        !/^\w{1,80}$/.test(o.icon.symbol) ||
        !integer(o.icon.frame, 0, 4095)
      )
        fail('Select a sprite and frame.')
    }
    if (o.metric !== null) metric(o.metric)
    if (typeof o.maximum === 'number') {
      if (!integer(o.maximum, 1, 2147483647)) fail('Enter a positive maximum up to 2147483647.')
    } else metric(o.maximum)
    if (
      typeof o.meter !== 'boolean' ||
      !['value', 'percent', 'hidden'].includes(o.number) ||
      !integer(o.low, 0, 100)
    )
      fail('Check the display and low threshold (0–100%).')
    if (!o.icon && (!o.metric || (!o.meter && !numbered(o)))) fail('Choose an icon, meter or number.')
    if (
      [o.fill, o.border, o.background, o.active].some(
        (c) => typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c),
      )
    )
      fail('Use six-digit hex colors.')
    if (!Array.isArray(o.actions) || o.actions.length > maxActions || typeof o.selectable !== 'boolean')
      fail('Use at most ' + maxActions + ' actions.')
    const actions = new Set<number>()
    for (const a of o.actions) {
      record(a, a?.kind === 'script' ? 'id label kind procedure' : 'id label kind')
      if (!integer(a.id, 1, 2147483647) || actions.has(a.id) || !label(a.label, 36))
        fail('Give each action a unique ID and a label up to 36 characters.')
      actions.add(a.id)
      if (a.kind === 'script') {
        if (typeof a.procedure !== 'string' || !hudProc.test(a.procedure))
          fail('Select or create a hud_ procedure.')
      } else if (!['run', 'prayers', 'special'].includes(a.kind)) fail('Unknown action.')
    }
    if (o.primary !== 0 && !actions.has(o.primary)) fail('Select a left-click action.')
  }
}

export function checkPrayerSet(prayers: HudView['prayers'], mask: number, level: number, members: boolean) {
  if (!integer(mask, 0, (1 << prayers.length) - 1)) return 'Invalid prayer selection.'
  for (const [i, prayer] of prayers.entries()) {
    if (!(mask & (1 << i))) continue
    if (prayer.level > level) return prayer.name + ' requires Prayer level ' + prayer.level + '.'
    if (prayer.members && !members) return prayer.name + ' requires a members world.'
    if (prayer.conflicts & mask) return 'Incompatible prayers selected.'
  }
  return ''
}
