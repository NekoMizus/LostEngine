import { expected, type Duel, type Fighter } from './melee.ts'

export const trialCap = 5000
export const tickCap = 3600
export type TrialOptions = { trials: number; seed: number; retaliate: boolean }
export type TrialRequest = { variants: Duel[]; options: TrialOptions }

// Mulberry32 gives the two variants the same starting stream for each fight.
// Only the distribution of RANDOMINC is modelled, not the server's internal seed.
function random(seed: number) {
  return (max: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max + 1))
  }
}

export function swing(attacker: Fighter, defender: Fighter, roll: (max: number) => number) {
  return roll(attacker.attack) > roll(defender.defence) ? roll(attacker.maxHit) : 0
}

export function trials({ player, npc }: Duel, { trials, seed, retaliate }: TrialOptions) {
  if (!Number.isInteger(trials) || trials < 1 || trials > trialCap)
    throw Error('Run 1 to ' + trialCap + ' trials.')
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw Error('Use a whole seed from 0 to 4294967295.')
  if (!expected(player, npc)) return { unwinnable: true } as const
  if (![player, npc].every((f) => Number.isInteger(f.interval) && f.interval > 0))
    throw Error('Invalid attack interval.')
  const victories: number[] = []
  let losses = 0
  for (let i = 0; i < trials; i++) {
    const roll = random(seed + i)
    let hp = player.effective.hitpoints,
      target = npc.effective.hitpoints
    let next = 1,
      reply = retaliate ? 2 : Infinity
    for (let tick = 1; tick <= tickCap; tick = Math.min(next, reply)) {
      if (tick === next) {
        target -= swing(player, npc, roll)
        if (target <= 0) {
          victories.push(tick)
          break
        }
        next += player.interval
      }
      if (tick === reply) {
        hp -= swing(npc, player, roll)
        if (hp <= 0) {
          losses++
          break
        }
        reply += npc.interval
      }
    }
  }
  victories.sort((a, b) => a - b)
  const wins = victories.length
  const percentile = (q: number) => victories[Math.ceil(q * wins) - 1]
  return {
    unwinnable: false,
    wins,
    losses,
    timeouts: trials - wins - losses,
    duration: wins
      ? {
          p10: percentile(0.1),
          median: percentile(0.5),
          p90: percentile(0.9),
          mean: victories.reduce((a, b) => a + b, 0) / wins,
        }
      : undefined,
  } as const
}
export type TrialResult = ReturnType<typeof trials>
