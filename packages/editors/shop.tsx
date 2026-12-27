import { useContext, useMemo, useState } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { AssetContext, Preview } from '../ui/widgets.tsx'
import { label } from '../formats/definitions.ts'
import { resolved } from '../formats/item.ts'
import { actionLinks } from '../formats/npc.ts'
import { removeFields, setField } from '../formats/records.ts'
import { moveStock, refill, shopOwners, shopPrice, type Stock } from '../formats/shop.ts'
import { LinkedSource, type SourceLink } from './linked-source.tsx'
import { report } from '../core/store.ts'

export function ShopEditor({
  text,
  line,
  stock,
  symbol,
  change,
}: {
  text: string
  line: number
  stock: Stock
  symbol: string
  change: (next: string) => void
}) {
  const { project } = useContext(AssetContext)
  const { catalog } = project
  const index = project.itemIndex!
  const { scripts, objects } = project.shopIndex!
  const items = useMemo(() => new Map(catalog.obj?.map((d) => [d.symbol, d])), [catalog])
  const owners = useMemo(
    () => shopOwners(catalog.npc ?? [], catalog.param ?? [], scripts, symbol, index),
    [catalog, scripts, symbol, index],
  )
  const [source, inspect] = useState<SourceLink>()
  const [selected, select] = useState(stock.rows.find((r) => r.slot >= 1 && r.slot <= stock.limit)?.slot ?? 1)
  const [destination, move] = useState('')
  const [current, simulate] = useState<string>()
  const [owner, choose] = useState(0)
  const { limit, rows, settings, enabled } = stock
  const slot = Math.min(selected, limit)
  const row = rows.find((r) => r.slot === slot)
  const values = row?.field.value.split(',') ?? ['', '1']
  const item = row && items.get(row.symbol)
  const repeated = !!row && rows.filter((r) => r.symbol === row.symbol).length > 1
  const cost = item ? Number(resolved(item.fields.cost ?? '1', index)) : NaN
  const seller = owners[owner]
  const price =
    row && seller && !repeated && current !== ''
      ? shopPrice(cost, seller.rates, Number(current ?? row.count), row.count, index)
      : undefined
  const query = values[0].toLowerCase()
  const suggestions = useMemo(
    () =>
      Array.from(objects.keys())
        .filter((name) => name.toLowerCase().includes(query))
        .slice(0, 100)
        .map((name) => <option key={name} value={name} />),
    [objects, query],
  )
  const to = Number(destination)
  const canMove =
    !!row &&
    to !== slot &&
    to >= 1 &&
    to <= limit &&
    Number.isInteger(to) &&
    rows.filter((r) => r.slot === slot).length === 1 &&
    rows.filter((r) => r.slot === to).length <= 1
  const swap = rows.some((r) => r.slot === to)

  function pick(n: number) {
    select(n)
    move('')
    simulate(undefined)
  }
  function update(i: number, value: string) {
    if (/,|\/\/|\/\*/.test(value)) return report('Enter one value without commas or comments.')
    const parts = [...values]
    if (i === 2 && !value) parts.splice(2, 1)
    else parts[i] = value
    change(setField(text, line, 'stock' + slot, parts.join(','), row?.field))
    simulate(undefined)
  }
  function setting(key: string, value: string) {
    if (/,|\/\/|\/\*/.test(value)) return report('Enter one value without commas or comments.')
    change(setField(text, line, key, value, settings.get(key)))
  }
  function link(target: SourceLink, title: string) {
    return (
      <button
        className="shopLink"
        key={target.file + target.line}
        onClick={() => inspect(target)}
        title={target.file + ' · ' + target.line}
      >
        {title}
        <ArrowUpRight />
      </button>
    )
  }
  if (source)
    return (
      <div className="shopSource">
        <LinkedSource handler={source} back="shop" close={() => inspect(undefined)} />
      </div>
    )
  return (
    <div className="shopEditor">
      <div className="shopShelf">
        <div className="shopRow">
          <strong>[{symbol}]</strong>
          <small className="right">
            {rows.length} stocked / {stock.capacity} slots
          </small>
        </div>
        <div className="shopGrid">
          {Array.from({ length: limit }, (_, i) => {
            const n = i + 1
            const entry = rows.find((r) => r.slot === n)
            const def = entry && items.get(entry.symbol)
            const name = 'Slot ' + n + ' · ' + (entry?.symbol || (entry ? 'Invalid' : 'Empty'))
            return (
              <button
                key={n}
                className={n === slot ? 'active' : ''}
                aria-label={name}
                aria-pressed={n === slot}
                title={name}
                onClick={() => pick(n)}
              >
                <small>{n}</small>
                {def ? <Preview def={def} /> : entry ? '?' : n === slot ? <Plus /> : null}
                {entry && <b>{entry.count}</b>}
              </button>
            )
          })}
        </div>
        {stock.capacity > 255 && <small>Only slots 1–255 can hold configured stock.</small>}
        <div className="shopRow">
          <label>
            Capacity
            <input
              value={settings.get('size')?.value ?? ''}
              onChange={(e) => setting('size', e.target.value.trim())}
            />
          </label>
          <label>
            Scope
            <select value={stock.scope} onChange={(e) => setting('scope', e.target.value)}>
              <option value="shared">Shared</option>
              <option value="temp">Temporary</option>
              <option value="perm">Permanent</option>
            </select>
          </label>
        </div>
        <div className="shopRow">
          {Object.entries({ restock: 'Restock', stackall: 'Stack all', allstock: 'Accept all stock' }).map(
            ([key, name]) => (
              <label className="shopFlag" key={key}>
                <input
                  type="checkbox"
                  checked={enabled(key)}
                  onChange={(e) => setting(key, e.target.checked ? 'yes' : 'no')}
                />
                {name}
              </label>
            ),
          )}
        </div>
        <small>
          {stock.scope === 'shared'
            ? 'Players share stock in this world.'
            : 'Each player has a separate inventory.'}{' '}
          {enabled('stackall') ? 'All items stack.' : 'Only stackable items stack.'}{' '}
          {enabled('allstock')
            ? 'General stores accept eligible unlisted items. With restocking, unlisted or zero-target stock also decreases every 100 ticks.'
            : 'Sales to this shop are limited to listed products.'}
        </small>
        {stock.issues.map((e, i) => (
          <p key={i}>
            {e.inherited ? 'Existing · ' : ''}
            {e.field.name} · {e.message}
          </p>
        ))}
      </div>
      <div className="shopDetail" key={slot}>
        {slot > 0 ? (
          <>
            <div className="shopRow">
              <strong>Slot {slot}</strong>
              {item && link(item, label(item))}
            </div>
            <label>
              Item symbol
              <input
                spellCheck={false}
                placeholder="Type to add an item"
                list="shop-items"
                value={values[0]}
                onChange={(e) => update(0, e.target.value.trim())}
              />
            </label>
            <datalist id="shop-items">{suggestions}</datalist>
            {row && (
              <div>
                <div className="shopRow">
                  <label>
                    Count
                    <input value={values[1] ?? ''} onChange={(e) => update(1, e.target.value.trim())} />
                  </label>
                  <label>
                    Rate (ticks)
                    <input
                      placeholder="Omitted"
                      value={values[2] ?? ''}
                      onChange={(e) => update(2, e.target.value.trim())}
                    />
                  </label>
                </div>
                {!stock.issues.some((e) => e.field === row.field) && (
                  <p>
                    {refill(stock, row.count, row.rate, {
                      repeated,
                      stackable: /^(yes|1|true)$/.test(item?.fields.stackable ?? ''),
                    })}{' '}
                    One tick is 0.6 s.
                  </p>
                )}
                <div className="shopRow">
                  <input
                    aria-label="Destination slot"
                    placeholder="Slot #"
                    type="number"
                    min={1}
                    max={limit}
                    value={destination}
                    onChange={(e) => move(e.target.value)}
                  />
                  <button
                    disabled={!canMove}
                    onClick={() => {
                      change(moveStock(text, stock, slot, to))
                      pick(to)
                    }}
                  >
                    {swap ? 'Swap' : 'Move'}
                  </button>
                  <button
                    onClick={() => {
                      change(removeFields(text, [row.field]))
                      pick(slot)
                    }}
                  >
                    Clear slot
                  </button>
                </div>
                <h4>Base cost · {Number.isFinite(cost) ? cost + ' gp' : 'Unknown'}</h4>
              </div>
            )}
          </>
        ) : (
          <p>Set capacity to add stock.</p>
        )}
        {owners.length > 1 && (
          <label>
            Pricing source
            <select value={owner} onChange={(e) => choose(+e.target.value)}>
              {owners.map((o, i) => (
                <option value={i} key={i}>
                  {o.npc ? label(o.npc) : 'Script'} · {o.call ? 'line ' + o.call.line : 'owned_shop'}
                </option>
              ))}
            </select>
          </label>
        )}
        {row && seller && (
          <>
            <label>
              Simulated stock
              <input
                type="number"
                min="0"
                max="2147483647"
                value={current ?? (Number.isFinite(row.count) ? row.count : '')}
                onChange={(e) => simulate(e.target.value)}
              />
            </label>
            <p>
              {price
                ? 'Buy for ' + price.purchase + ' gp · Sell for ' + price.resale + ' gp'
                : 'Estimate unavailable'}
            </p>
            <small>
              Standard script estimate per item. Custom rules, availability and trade restrictions can change
              the result.
            </small>
          </>
        )}
        <h4>Shopkeepers &amp; scripts</h4>
        {!seller && <p>No matching shopkeeper or direct shop call.</p>}
        {seller?.npc && link(seller.npc, label(seller.npc) + ' · ' + seller.npc.symbol)}
        {seller?.call && link(seller.call, 'Open shop · line ' + seller.call.line)}
        {seller?.npc &&
          Object.entries(seller.npc.fields)
            .filter(([k, v]) => /^op[1-5]$/.test(k) && /trade/i.test(v))
            .flatMap(([key]) =>
              actionLinks(
                project.npcHandlers ?? [],
                key,
                seller.npc!.symbol,
                seller.npc!.fields.category,
              ).map((h) => link(h, h.trigger + ' · ' + h.target)),
            )}
        {scripts.filter((s) => !s.inventory).map((s) => link(s, s.name))}
      </div>
    </div>
  )
}
