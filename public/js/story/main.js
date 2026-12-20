// 3단계: 칸토 1 (돈키호테) 3라운드.
import { modal } from '../ui/dom.js';
import { loadGameData } from '../ui/data.js';
import { createView } from '../ui/view.js';
import { createScene } from '../ui/scene.js';
import { createBattle } from '../ui/battle.js';
import { createRound } from '../core/rules.js';

const data = await loadGameData();
const view = createView(data);
const scene = createScene(data);
const battle = createBattle({ data, view, scene });
const cfg = { id: 'don_quixote', ...data.opponents.don_quixote };

scene.setBackground('bg_bar');
scene.setOpponent(cfg.id);

await modal('칸토 1. 돈키호테', '3라운드를 모두 이기면 클리어.', [{ label: '대결한다', value: true }]);

let round = 1;
while (round <= 3) {
  const state = createRound({
    player: { maxIntox: 15, handMax: 2 },
    opponent: { id: cfg.id, max: cfg.max[round - 1], handMax: cfg.handMax },
  });
  const result = await battle(state, cfg);
  if (result === 'win' || result === 'overkill_win') {
    await modal(`라운드 ${round} 승리`, result === 'overkill_win' ? '오버킬!' : '', [{ label: '계속', value: true }]);
    round += 1;
  } else {
    await modal(result === 'draw' ? '무승부' : '패배', '같은 라운드를 다시 합니다.', [{ label: '재도전', value: true }]);
  }
}
await modal('칸토 1 클리어', '돈키호테를 이겼습니다!', [{ label: '타이틀로', value: true }]);
location.href = 'index.html';
