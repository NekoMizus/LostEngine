import { skillScript } from './skill-script.ts'
import { quote } from '../formats/dialogue.ts'
import { coord, coursePillars, gameSymbol, type Gameplay, type Leg } from './gameplay.ts'

function travel(g: Extract<Gameplay, { kind: 'travel' }>) {
  const [a, landA, b, landB] = g.points.map(coord)
  return `[opnpc1,${gameSymbol(g)}]
def_coord $dest;
if (npc_coord = ${a}) {
    $dest = ${landB};
} else if (npc_coord = ${b}) {
    $dest = ${landA};
} else {
    return;
}
${
  g.members
    ? `if (map_members = 0) {
    mes("This route only runs on members' worlds.");
    return;
}
`
    : ''
}if (map_blocked($dest) = true) {
    mes("The arrival tile is unavailable.");
    return;
}
${
  g.coins
    ? `if (inv_total(inv, coins) < ${g.coins}) {
    mes("You need ${g.coins} coins to travel.");
    return;
}
inv_del(inv, coins, ${g.coins});
`
    : ''
}mes("You travel on the ${g.name} route.");
p_teleport($dest);
`
}

function patrol(g: Extract<Gameplay, { kind: 'patrol' }>, legs: Leg[]) {
  const name = gameSymbol(g)
  // npc_walk queues one greedy waypoint. Split the checked route at each
  // change in direction so it can round corners without native patrol warps.
  const turns = legs.flatMap(({ from, path }) =>
    path.slice(0, -1).flatMap((p, i) => {
      const a = path[i - 1],
        b = path[i + 1]
      if (i && p.x - a.x === b.x - p.x && p.z - a.z === b.z - p.z) return []
      return [{ at: coord(p), wait: i ? 0 : g.waits[from] }]
    }),
  )
  if (turns.length > 128) throw Error('This route needs over 128 turns. Shorten the patrol.')
  const stage = '%' + name + '_turn'
  const cases = turns
    .map(({ at, wait }, i) => {
      const next = (i + 1) % turns.length
      return `    case ${i} :
        $target = ${at};
        if (npc_coord = $target) {
            ${stage} = ${next};
            ${
              wait
                ? `npc_settimer(${wait});
            return;`
                : `$target = ${turns[next].at};`
            }
        }`
    })
    .join('\n')
  const recover = turns
    .map(
      (
        { at },
        i,
      ) => `if (npc_coord ! ${at} & npc_range(${at}) < $nearest & lineofwalk(npc_coord, ${at}) = true) {
    $nearest = npc_range(${at});
    $target = ${at};
    ${stage} = ${i};
}`,
    )
    .join('\n')
  return `[ai_timer,${name}]
if (%npc_poison > 0) {
    ~npc_poison_timer;
    if (%npc_poison > 0) return;
}
npc_settimer(1);
if (npc_getmode ! none | coordy(npc_coord) ! ${g.points[0].level}) return;
if (npc_stat(hitpoints) = 0 | (%npc_lastcombat > 0 & add(%npc_lastcombat, 8) > map_clock)) {
    npc_walk(npc_coord);
    return;
}
def_coord $target;
switch_int (${stage}) {
${cases}
    case default : ${stage} = 0; return;
}
if (lineofwalk(npc_coord, $target) = true) {
    npc_walk($target);
    return;
}
// Displaced or blocked. Rejoin at the closest visible turn or wait in place.
def_int $nearest = 64;
$target = npc_coord;
${recover}
npc_walk($target);
`
}

function scene(g: Extract<Gameplay, { kind: 'cutscene' }>) {
  const name = gameSymbol(g)
  const delay = (ticks: number) => (ticks ? `if (~${name}_hold($origin, ${ticks}) = false) return;\n` : '')
  const sequence = g.shots
    .map(
      (s, i) => `// Shot ${i + 1}
${delay(s.delay)}cam_moveto(${coord(g.points[i * 2 + 1])}, ${s.height}, ${i ? '12, 60' : '232, 232'});
cam_lookat(${coord(g.points[i * 2 + 2])}, ${s.aim}, ${i ? '12, 60' : '232, 232'});
${s.line.trim() ? 'mes(' + quote(g.name + ': ' + s.line) + ');\n' : ''}${delay(s.duration)}`,
    )
    .join('\n')
  return `[opnpc1,${name}]
if (npc_coord ! ${coord(g.points[0])}) return;
p_stopaction;
// A normal timer can only run again once the protected delay releases.
settimer(${name}_reset, 1);
~${name}_play(coord);
~${name}_end;

[proc,${name}_play](coord $origin)
${sequence}
[proc,${name}_hold](coord $origin, int $ticks)(boolean)
while ($ticks > 0) {
    p_delay(0);
    if (coord ! $origin | (%lastcombat > 0 & add(%lastcombat, 8) > map_clock)) return(false);
    $ticks = sub($ticks, 1);
}
return(true);

[timer,${name}_reset]
~${name}_end;

[proc,${name}_end]
cleartimer(${name}_reset);
cam_reset;
`
}

function course(g: Extract<Gameplay, { kind: 'course' }>) {
  const name = gameSymbol(g)
  const step = '%' + name + '_next',
    start = '%' + name + '_start'
  const points = g.points.map(coord)
  const back = points.at(-1)
  const triggers = coursePillars(g)
    .map(
      ({ symbol }, i) => `[oploc1,${symbol}]
if (loc_coord = ${points[i]}) ~${name}_tag(${i});

[oploc2,${symbol}]
~${name}_abandon;
`,
    )
    .join('\n')
  return `${triggers}
[proc,${name}_tag](int $marker)
if (${step} > 0 & sub(map_clock, ${start}) >= ${g.limit}) {
    ~${name}_timeout;
    return;
}
if ($marker = 0) {
    if (${step} > 0) {
        mes("Already running. Use Abandon to stop.");
        return;
    }
    ${step} = 1;
    ${start} = map_clock;
    settimer(${name}_clock, ${g.limit});
    mes("Go! Tag ${g.checkpoints} checkpoint${g.checkpoints === 1 ? '' : 's'} in order, then the finish.");
    return;
}
if (${step} = 0) {
    mes("Tag the start first.");
    return;
}
if ($marker <= ${g.checkpoints}) {
    if (${step} ! $marker) {
        mes("Tag the checkpoints in order.");
        return;
    }
    ${step} = add($marker, 1);
    mes("Checkpoint <tostring($marker)> of ${g.checkpoints}.");
    return;
}
if (${step} ! ${g.checkpoints + 1}) {
    mes("You missed a checkpoint.");
    return;
}
def_int $elapsed = sub(map_clock, ${start});
~${name}_clear;
mes(${quote(g.message)});
mes("Time: <tostring($elapsed)> ticks.");
if (map_blocked(${back}) = false) p_teleport(${back});

[proc,${name}_abandon]
if (${step} = 0) return;
~${name}_clear;
mes("Run abandoned.");

[timer,${name}_clock]
~${name}_timeout;

[proc,${name}_timeout]
~${name}_clear;
mes("Time is up. Tag the start to try again.");

[proc,${name}_clear]
cleartimer(${name}_clock);
${step} = 0;
${start} = 0;
`
}

export function gameplayScript(g: Gameplay, legs: Leg[]) {
  switch (g.kind) {
    case 'travel':
      return travel(g)
    case 'patrol':
      return patrol(g, legs)
    case 'cutscene':
      return scene(g)
    case 'course':
      return course(g)
    case 'skill':
      return skillScript(g)
  }
}
