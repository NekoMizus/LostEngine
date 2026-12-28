import {
  checkPrayerSet,
  hasPrayers,
  hudPanel,
  iconKey,
  orbBounds,
  type HudRequest,
  type HudState,
  type HudView,
} from '../formats/hud.ts'
import { orbClip, orbText, paintOrb, spriteCanvas } from './hud.ts'

const css = `
:host { font: bold 12px Arial; text-align:left; color:#ffdc80; user-select:none }
button { cursor:pointer; font:inherit; color:inherit; background:transparent; padding:0; border:0; pointer-events:auto }
button:focus-visible {outline:2px solid #fff1a1; outline-offset:-2px}
.orb { position:absolute }
.orb[aria-disabled=true], .orb:not([aria-haspopup]) {cursor:default}
.dismiss {position:absolute;inset:0;pointer-events:auto}
.orb:focus-visible {filter:brightness(1.4)}
canvas { display:block; image-rendering:pixelated }
section, output { overflow-wrap:anywhere; position:absolute; box-sizing:border-box; right:4px; border:1px solid #080705; background:#2a231c; box-shadow:inset 0 0 0 1px #88785a,0 2px 6px #0009; padding:4px; text-shadow:1px 1px #000 }
output { color:#fff; max-width:300px; background:#1a1614f0; padding:5px 9px }
section { pointer-events:auto; width:200px; max-height:495px; overflow:auto }
strong { display:block; color:#e1b56e; padding:4px; margin-bottom:2px; background:#15110e }
section button { display:block; width:100%; text-align:left; padding:5px; color:#fff; overflow-wrap:anywhere; text-shadow:inherit }
section button:hover:not(:disabled), section button:focus-visible { background:#574932; color:#fff282 }
section button:disabled { opacity:.48; cursor:default }
section .choice {color:#a4f471}
.grid {display:grid; grid-template-columns:repeat(5,1fr); max-height:252px; overflow:auto}
.grid button {display:grid; place-items:center; padding:2px; border:1px solid transparent}
.grid button.choice {border:1px solid #ffdc80; background:#79602f}
.grid canvas { width:28px; height:28px }
small {display:block; padding:5px; min-height:25px; color:#efdda7; font-size:11px}
`

export function overlay(
  host: HTMLElement,
  layout: HudView,
  send: (req: HudRequest) => void,
  preview = false,
) {
  const root = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent =
    css + (preview ? 'section {zoom:.7;max-height:216px;overflow:auto} output{zoom:.7;max-width:330px}' : '')
  const tip = document.createElement('output')
  const menu = document.createElement('section')
  menu.setAttribute('aria-label', 'Orb options')
  const dismiss = document.createElement('div')
  dismiss.className = 'dismiss'
  dismiss.hidden = menu.hidden = tip.hidden = true
  dismiss.onclick = () => close()
  dismiss.oncontextmenu = (e) => {
    e.preventDefault()
    close()
  }
  const controller = new AbortController()
  const { signal } = controller
  let state: HudState,
    hover = -1,
    selected = -1,
    keyboard = false
  function close(focus = false) {
    dismiss.hidden = menu.hidden = true
    menu.replaceChildren()
    if (focus && keyboard && selected !== -1) buttons[selected].focus({ preventScroll: true })
    selected = -1
  }
  function draw(i: number) {
    const button = buttons[i],
      orb = layout.orbs[i],
      value = state.orbs[i]
    const icon = orb.icon ? layout.icons[iconKey(orb.icon)] : undefined
    const title =
      orbText(orb, value) + (orb.actions.length && !state.enabled ? ' · Unavailable right now' : '')
    button.setAttribute('aria-label', title)
    button.dataset.active = String(value.active)
    button.dataset.value = String(value.value)
    button.dataset.primary = String(value.primary)
    button.setAttribute('aria-disabled', String(!state.enabled))
    paintOrb(button.firstChild as HTMLCanvasElement, orb, value, icon, hover === i)
    if (hover === i) {
      tip.hidden = !menu.hidden
      tip.textContent = title
      tip.style.top = (preview ? (orb.y > 90 ? 5 : 155) : orb.y + Math.ceil(orb.size / 2) + 3) + 'px'
    }
  }
  function entry(parent: HTMLElement | ShadowRoot, label: string, click: () => void, chosen = false) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    if (chosen) button.className = 'choice'
    button.onclick = click
    parent.append(button)
    return button
  }
  function options(i: number, mode: 'menu' | 'prayers' | 'default' = 'menu') {
    const o = layout.orbs[i],
      value = state.orbs[i]
    if (!state.enabled || !o.actions.length) return
    selected = i
    tip.hidden = true
    dismiss.hidden = menu.hidden = false
    menu.scrollTop = 0
    const heading = document.createElement('strong')
    heading.textContent =
      mode === 'menu' ? o.name : mode === 'prayers' ? 'Set up quick prayers' : 'Left-click action'
    menu.replaceChildren(heading)
    const submit = (request: HudRequest) => {
      send(request)
      close(true)
    }
    if (mode === 'prayers') {
      let mask = value.prayers
      const grid = document.createElement('div'),
        hint = document.createElement('small')
      grid.className = 'grid'
      menu.append(grid, hint)
      const update = () => {
        hint.textContent =
          checkPrayerSet(layout.prayers, mask, state.prayerLevel, state.members) ||
          'Choose compatible prayers, then save.'
        layout.prayers.forEach((_, index) => {
          const active = !!(mask & (1 << index)),
            el = grid.children[index]
          const p = layout.prayers[index]
          ;(el as HTMLButtonElement).disabled =
            !active && (p.level > state.prayerLevel || (p.members && !state.members))
          el.classList.toggle('choice', active)
          el.setAttribute('aria-pressed', String(active))
        })
      }
      layout.prayers.forEach((p, index) => {
        const bit = 1 << index
        const text = p.name + ' · Level ' + p.level + (p.members ? ' · Members' : '')
        const button = entry(grid, '', () => {
          mask = mask & bit ? mask & ~bit : (mask & ~p.conflicts) | bit
          update()
        })
        button.title = text
        button.setAttribute('aria-label', p.name)
        button.onfocus = button.onmouseenter = () => {
          hint.textContent = text
        }
        button.append(spriteCanvas(layout.icons['prayeron,' + index]))
      })
      update()
      entry(menu, 'Save quick prayers', () => submit({ kind: 'prayers', orb: o.id, mask }))
      entry(menu, 'Clear selection', () => {
        mask = 0
        update()
      })
    } else {
      for (const a of o.actions) {
        const chosen = a.id === value.primary
        entry(
          menu,
          a.label + (chosen ? '  ✓' : ''),
          () => submit({ kind: mode === 'default' ? 'default' : 'use', orb: o.id, action: a.id }),
          chosen,
        )
      }
      if (mode === 'default')
        entry(menu, 'Restore designer default', () => submit({ kind: 'default', orb: o.id, action: 0 }))
      else {
        if (hasPrayers(o)) entry(menu, 'Set up quick prayers', () => options(i, 'prayers'))
        if (o.selectable) entry(menu, 'Set left-click action', () => options(i, 'default'))
      }
    }
    entry(menu, 'Cancel', () => close(true))
    menu.style.top = preview
      ? '5px'
      : Math.max(0, Math.min(500 - menu.offsetHeight, o.y + Math.ceil(o.size / 2))) + 'px'
    menu.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }
  const buttons = layout.orbs.map((orb, i) => {
    const b = orbBounds(orb)
    const button = entry(root, '', () => {
      if (!menu.hidden) close()
      else if (state.enabled && state.orbs[i].primary) send({ kind: 'use', orb: orb.id })
    })
    button.className = 'orb'
    if (orb.actions.length) button.setAttribute('aria-haspopup', 'true')
    button.onmousedown = (e) => e.preventDefault()
    button.dataset.orb = orb.id
    Object.assign(button.style, {
      left: (preview ? 0 : hudPanel.left) + b.x + 'px',
      top: b.y + 'px',
      clipPath: orbClip(orb),
    })
    button.append(document.createElement('canvas'))
    button.oncontextmenu = (e) => {
      e.preventDefault()
      options(i)
    }
    button.onmouseenter = () => {
      hover = i
      draw(i)
    }
    button.onmouseleave = () => {
      hover = -1
      tip.hidden = true
      draw(i)
    }
    return button
  })
  root.append(style, tip, dismiss, menu)
  document.addEventListener(
    'pointerdown',
    (e) => {
      keyboard = false
      if (!menu.hidden && !e.composedPath().includes(host)) close()
    },
    { capture: true, signal },
  )
  document.addEventListener(
    'keydown',
    (e) => {
      keyboard = true
      if (menu.hidden) return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
      }
      if (['Tab', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
        e.preventDefault()
        const items = Array.from(menu.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[]
        const current = items.findIndex((el) => el === root.activeElement)
        const delta = e.shiftKey || e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
        items[(current + delta + items.length) % items.length].focus()
      }
    },
    { capture: true, signal },
  )
  return {
    update(next: HudState) {
      state = next
      if (!state.enabled) close()
      buttons.forEach((_, i) => draw(i))
    },
    drawOn(ctx: CanvasRenderingContext2D) {
      for (const button of buttons)
        ctx.drawImage(button.firstChild as HTMLCanvasElement, button.offsetLeft, button.offsetTop)
    },
    dispose() {
      controller.abort()
      host.remove()
    },
  }
}
