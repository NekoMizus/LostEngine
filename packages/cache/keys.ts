import fs from 'node:fs'
import { check } from './checks.ts'

// Standard JS5 XTEA with the explicitly supplied group key. Never modify the cache buffer.
export function decryptGroup(container: Buffer, key: number[]) {
  const b = Buffer.from(container)
  for (let i = 5; i + 8 <= b.length; i += 8) {
    let a = b.readInt32BE(i),
      c = b.readInt32BE(i + 4),
      sum = 0xc6ef3720
    for (let round = 0; round < 32; round++) {
      c = (c - ((((a << 4) ^ (a >>> 5)) + a) ^ (sum + key[(sum >>> 11) & 3]))) | 0
      sum = (sum - 0x9e3779b9) | 0
      a = (a - ((((c << 4) ^ (c >>> 5)) + c) ^ (sum + key[sum & 3]))) | 0
    }
    b.writeInt32BE(a, i)
    b.writeInt32BE(c, i + 4)
  }
  return b
}
export function readKeys(file?: string) {
  const keys = new Map<string, number[]>()
  if (!file) return keys
  const stat = fs.lstatSync(file)
  check(stat.isFile() && stat.size <= 16 * 1024 ** 2, 'Invalid key file')
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
  check(Array.isArray(rows), 'Expected OpenRS2 key list')
  for (const { archive, group, name_hash, key } of rows) {
    check(
      Number.isInteger(archive) &&
        Number.isInteger(group) &&
        (name_hash == null || Number.isInteger(name_hash)) &&
        Array.isArray(key) &&
        key.length === 4 &&
        key.every((n) => Number.isInteger(n) && n >= -2147483648 && n <= 4294967295),
      'Invalid key row',
    )
    const id = [archive, group, name_hash == null ? '' : name_hash | 0].join('/')
    check(!keys.has(id), 'Duplicate group key')
    if (key.some(Boolean)) keys.set(id, key)
  }
  return keys
}
