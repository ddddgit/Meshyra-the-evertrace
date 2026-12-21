import './styles.css';
import { Game } from './game/Game';
import { loadModels } from './game/models';
import { loadScenery } from './game/scenery';
import { loadBlenderScenery, loadTerrainData, sceneManifest } from './game/terrainData';
import { CHAPTER1 } from './game/data';

const app = document.getElementById('app');
if (!app) throw new Error('#app mount point missing from index.html');

// The terrain's height comes from the Blender scene export; it has to be in before the world is built.
await loadTerrainData();
checkMarkers();

const game = new Game(app);
game.start();

// Meshy GLBs and the Blender-made trees / grass load in the background; anything missing falls back to simple shapes.
void Promise.all([loadModels(), loadScenery(), loadBlenderScenery()]).then(([report, , blender]) => {
  game.arena.applyScenery();
  // The scene authored in Blender takes over the ground, trees and static landmarks (add ?codeScenery to keep the old ones).
  if (blender) game.arena.applyBlenderScenery();
  game.onModelsLoaded(report);
});

/** The Blender scene's markers and the game's own layout must agree; say so once, loudly, if they do not. */
function checkMarkers(): void {
  const m = sceneManifest();
  if (!m) return;
  const lm = (id: string) => CHAPTER1.landmarks.find((l) => l.id === id)!;
  const want: Record<string, { x: number; z: number }> = {
    MARK_spawn: CHAPTER1.respawn.cabin,
    MARK_rune_center: CHAPTER1.rune,
    MARK_clue_fire: lm('burntTree'),
    MARK_clue_water: lm('creekBed'),
    MARK_clue_electric: lm('lightningTree'),
    MARK_exit: { x: 0, z: CHAPTER1.ending.readZ },
  };
  const off = Object.entries(want)
    .map(([name, p]) => ({ name, mark: m.markers[name]?.position, p }))
    .filter((e) => !e.mark || Math.hypot(e.mark[0] - e.p.x, e.mark[2] - e.p.z) > 0.05)
    .map((e) => `${e.name} ${e.mark ? `(${e.mark[0]}, ${e.mark[2]})` : 'missing'} vs game (${e.p.x}, ${e.p.z})`);
  if (off.length) console.error(`[scene] markers in the Blender export disagree with the game's layout: ${off.join('; ')}`);
  else console.info(`[scene] ${Object.keys(want).length} markers match the game's layout`);
}
