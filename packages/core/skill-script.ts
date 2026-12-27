import { gameSymbol, type Skill } from './gameplay.ts'

export function skillScript(g: Skill) {
  const s = gameSymbol(g)
  const cap = g.thresholds.at(-1)
  const unlock = g.thresholds[g.unlock - 1]
  const levels = g.thresholds.slice(1).map((next, i) => `if ($xp < ${next}) return(${i + 1}, ${next});`)
  return `// LostEngine custom skill: ${s}
// Landmark actions. A new interaction cancels the pending weak queue.
[oploc1,${s}]
~${s}_begin(1, loc_coord);

[oploc2,${s}]
~${s}_begin(2, loc_coord);

[oploc3,${s}]
clearqueue(${s}_complete);
~${s}_progress;

[proc,${s}_begin](int $action, coord $marker)
clearqueue(${s}_complete);
if (coordy(coord) ! coordy($marker) | distance(coord, $marker) ! 1) return;
if ($action = 2 & %${s}_xp < ${unlock}) {
    mes("You need level ${g.unlock} ${g.name} to use ${g.advanced}.");
    return;
}
if ($action = 1 & %${s}_xp >= ${cap}) {
    mes("You have reached the maximum ${g.name} level.");
    return;
}
if (%lastcombat > 0 & sub(map_clock, %lastcombat) < 8) {
    mes("Finish combat first.");
    return;
}
mes("You study the landmark. Stay still for ${g.ticks} tick${g.ticks === 1 ? '' : 's'}.");
weakqueue*(${s}_complete, ${g.ticks - 1})($action, coord, $marker, map_clock, %lastcombat);

// Validate the original position, target and unlock again before awarding XP.
[queue,${s}_complete](int $action, coord $origin, coord $marker, int $started, int $combat)
if (coord ! $origin | %lastcombat ! $combat | sub(map_clock, $started) ! ${g.ticks}) return;
if (coordy(coord) ! coordy($marker) | distance(coord, $marker) ! 1) return;
if (loc_find($marker, ${s}) = false) return;
if ($action = 1) {
    ~${s}_award(${g.xp});
} else if ($action = 2 & %${s}_xp >= ${unlock}) {
    mes("Landmark: X <tostring(coordx($marker))>, Z <tostring(coordz($marker))>, plane <tostring(coordy($marker))>.");
    ~${s}_award(${g.advancedXp});
}

// Level and next cumulative XP threshold. Zero means maximum level.
[proc,${s}_level](int $xp)(int, int)
${levels.join('\n')}
return(${g.thresholds.length}, 0);

// Limit the gain before addition to keep the saved integer in range.
[proc,${s}_award](int $amount)
if ($amount <= 0 | %${s}_xp >= ${cap}) return;
def_int $xp = max(0, %${s}_xp);
def_int $gain = min($amount, sub(${cap}, $xp));
def_int $before;
def_int $after;
def_int $next;
$before, $next = ~${s}_level($xp);
%${s}_xp = add($xp, $gain);
$after, $next = ~${s}_level(%${s}_xp);
mes("You gain <tostring($gain)> ${g.name} XP.");
if ($after > $before) mes("${g.name} level <tostring($before)> to <tostring($after)>.");
if ($before < ${g.unlock} & $after >= ${g.unlock}) mes("You unlock ${g.advanced}.");
if ($next = 0) mes("You have reached the maximum ${g.name} level.");

// Read-only progress dialogue.
[proc,${s}_progress]
def_int $xp = %${s}_xp;
def_int $level;
def_int $next;
$level, $next = ~${s}_level($xp);
def_string $goal = "Maximum level reached.";
if ($next > 0) $goal = "<tostring(sub($next, $xp))> XP to the next level at <tostring($next)> XP.";
def_string $unlock = "${g.advanced} unlocks at level ${g.unlock}.";
if ($level >= ${g.unlock}) $unlock = "${g.advanced} unlocked.";
~mesbox("${g.name} - Level <tostring($level)>|<tostring($xp)> / ${cap} XP|<$goal>|<$unlock>");
`
}
