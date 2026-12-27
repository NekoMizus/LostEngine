import { expect, it } from 'vitest'
import { sourceDefinitions } from '../packages/formats/definitions.ts'
import { record, removeFields, setField } from '../packages/formats/records.ts'
import {
  moveStock,
  refill,
  shopOwners,
  shopPrice,
  shopScripts,
  shopStock,
  stocked,
} from '../packages/formats/shop.ts'

const objects = new Map([
  ['a', 0],
  ['b+c', 65534],
  ['invalid', 65535],
])
const index = {
  constants: new Map([
    ['count', '5'],
    ['ticks', '100'],
  ]),
  symbols: new Map(),
  params: new Map(),
}
const parse = (text: string) => shopStock(record(text, 1)!.fields, index, objects)
const body = '[shop]\nsize=40\nscope=shared\nrestock=yes\n'
it.each(['\n', '\r\n'])('keeps sparse positions and untouched source with %j', (nl) => {
  const source = (
    body + '  stock1 = a,^count  // old\n/*\nstock2=b,1\n*/\nstock4=b+c,0,0\n\n[other]\nsize=1\nstock1=a,1'
  ).replaceAll('\n', nl)
  const shop = parse(source)
  expect(shop.issues).toEqual([])
  expect(shop.rows.map((r) => [r.slot, r.count, r.rate])).toEqual([
    [1, 5, 0],
    [4, 0, 0],
  ])
  expect(moveStock(source, shop, 1, 1)).toBe(source)
  expect(setField(source, 1, 'stock1', 'a,^count', shop.rows[0].field)).toBe(source)
  const moved = moveStock(source, shop, 1, 3)
  expect(moved).toBe(source.replace('stock1', 'stock3'))
  const swapped = moveStock(moved, parse(moved), 3, 4)
  expect(swapped).toBe(source.replace('stock4', 'stock3').replace('stock1', 'stock4'))
  expect(moveStock(swapped, parse(swapped), 4, 3)).toBe(moved)
  expect(removeFields(source, [shop.rows[0].field])).toBe(source.replace('stock1 = a,^count  ', ''))
  expect(setField(source, 1, 'stock1', 'a,2,^ticks', shop.rows[0].field)).toBe(
    source.replace('^count', '2,^ticks'),
  )
  expect(setField(source, 1, 'stock3', 'a,1')).toBe(source.replace('b+c,0,0', 'b+c,0,0' + nl + 'stock3=a,1'))
  expect(() => moveStock(source, shop, 1, 41)).toThrow(/outside/)
})
it('uses the highest slot for the byte limit and permits repeated products', () => {
  expect(parse(body.replace('40', '65535') + 'stock1=a,0\nstock255=a,65535,2147483647').issues).toEqual([])
  expect(parse(body.replace('40', '256') + 'stock256=a,0').issues).toHaveLength(1)
  expect(parse(body.replace('40', '65536')).issues).toHaveLength(1)
  expect(parse(body + 'stock1=a,^count,^ticks').rows[0].rate).toBe(100)
  expect(stocked({ scope: 'shared' })).toBe(false)
  expect(stocked({ restock: 'yes' })).toBe(true)
  expect(stocked({ stock3: 'a,1' })).toBe(true)
})
it.each([
  'stock0=a,1',
  'stock41=a,1',
  'stockX=a,1',
  'stock1=a,1\nstock01=a,2',
  'stock1=a,',
  'stock1=a,1,',
  'stock1=a,1,1,2',
  'stock1=missing,1',
  'stock1=invalid,1',
  'stock1=a,-1',
  'stock1=a,65536',
  'stock1=a,0,2147483648',
  'stock1=a,1,-1',
  'stock1=a,2.5',
  'stock1=a,1,2junk',
  'stock1=a,^missing',
])('rejects %s', (input) => {
  expect(parse(body + input).issues.some((e) => !e.inherited)).toBe(true)
})
it('distinguishes inherited errors from newly invalid stock', () => {
  const old = record(body + 'stock1=missing,1', 1)!.fields
  const next = record(body + 'stock1=missing,1\nstock2=missing,1', 1)!.fields
  expect(shopStock(next, index, objects, old).issues.map((x) => x.inherited)).toEqual([true, false])
})
it('explains tick alignment and disabled refills', () => {
  const shop = parse(body)
  expect(refill(shop, 2, 5)).toContain('3 s–6 s')
  expect(refill(shop, 2, 5, { repeated: true, stackable: true })).toContain('another slot')
  expect(refill(shop, 2, 5, { repeated: false, stackable: false })).toContain('Stack all')
  expect(refill(shop, 5, 0)).toContain('omitted or zero')
  expect(refill(shop, 0, 5)).toContain('No refill')
  expect(refill(parse(body.replace('yes', 'no')), 2, 5)).toContain('disabled')
  expect(refill(parse(body.replace('shared', 'temp')), 2, 5)).toContain('Only shared')
})
it('links exact owners and direct calls, ignoring strings and comments', () => {
  const npcs = sourceDefinitions.read(
    '[zeke]\nparam=owned_shop,shop\nparam=shop_sell_multiplier,1000\n[other]\nparam=owned_shop,shop2',
    'a.npc',
    new Map(),
  )
  const params = sourceDefinitions.read(
    '[shop_buy_multiplier]\ndefault=550\n[shop_delta]\ndefault=20',
    'a.param',
    new Map(),
  )
  const scripts = shopScripts(
    `// ~openshop(shop,1,2,3,"")
[proc,calc_shop_value]
/* [proc,price_mod] */
[opnpc3,other]
mes("~openshop(shop,1,2,3,");
~openshop(shop, 400, 1300, 30, "Title");
[proc,test]
~openshop(shop2, 1, 2, 3, "Title");`,
    'a.rs2',
  )
  expect(scripts.map((s) => s.line)).toEqual([2, 6, 8])
  const owners = shopOwners(npcs, params, scripts, 'shop', index)
  expect(owners.map((o) => o.npc?.symbol)).toEqual(['zeke', 'other'])
  expect(owners.map((o) => o.rates)).toEqual([
    ['550', '1000', '20'],
    ['400', '1300', '30'],
  ])
  expect(scripts[2].npc).toBeUndefined()
})
it('prices individual trades using shop multipliers, clamps, truncation and purchase floor', () => {
  const price = (cost: number, amount: number) => shopPrice(cost, ['550', '1000', '20'], amount, 5, index)
  expect(price(32, 5)).toEqual({ purchase: 32, resale: 17 })
  expect(price(32, 1)).toEqual({ purchase: 34, resale: 20 })
  expect(price(1, 200)).toEqual({ purchase: 1, resale: 0 })
  expect(price(100, 200)).toEqual({ purchase: 10, resale: 10 })
  expect(shopPrice(100, ['400', '1300', '30'], 0, 1000, index)).toEqual({ purchase: 630, resale: 540 })
  expect(shopPrice(100, ['400', '$sell', '30'], 0, 1000, index)).toBeUndefined()
})

it('associates calls in local procedures and labels with the referring NPC', () => {
  const links = shopScripts(
    `[opnpc1,zaff]
~openshop_zaff;
[opnpc3,zaff]
~openshop_zaff;
[proc,openshop_zaff]
~openshop(staffshop, 550, 1000, 20, "Staves");
[label,store]
~openshop(other, 400, 1300, 30, "General");
[opnpc4,keeper]
@store;`,
    'shop.rs2',
  )
  expect(links.map((l) => l.npc)).toEqual(['zaff', 'keeper'])
})
