import fs from 'node:fs'
import path from 'node:path'

// Two static spawns get the engine's normal death/respawn lifecycle. Give
// the combat queues deterministic hit sizes so the boundary is reproducible.
export function placeBosses(root: string) {
  const pack = fs.readFileSync(path.join(root, 'pack/npc.pack'), 'utf8')
  const id = /^(\d+)=boss_night_warden$/m.exec(pack)![1]
  const map = path.join(root, 'maps/m50_50.jm2')
  fs.writeFileSync(
    map,
    fs
      .readFileSync(map, 'utf8')
      .replace('==== NPC ====', '==== NPC ====\n0 21 18: ' + id + '\n0 25 18: ' + id),
  )
  fs.writeFileSync(
    path.join(root, 'scripts/general/scripts/test_wardens.rs2'),
    `[proc,test_warden_hit](int $amount)
if ($amount < 0) {
    npc_statheal(hitpoints, sub(0, $amount), 0);
    return;
}
npc_heropoints(min(npc_stat(hitpoints), $amount));
~npc_retaliate(0);
npc_queue(2, $amount, 0);
`,
  )
}
