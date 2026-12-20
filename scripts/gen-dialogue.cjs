// DESIGN.md 3.6 의 YAML 블록을 data/dialogue/<id>.json 으로 옮긴다: node scripts/gen-dialogue.cjs
const fs = require('fs');
const ids = ['don_quixote', 'rodion', 'ishmael', 'jia_xichun', 'outis', 'faust'];
const text = fs.readFileSync('DESIGN.md', 'utf8').replace(/\r/g, '');
const blocks = [...text.matchAll(/#### 칸토 (\d)\.[^\n]*\n\n```yaml\n([\s\S]*?)```/g)];
if (blocks.length !== 6) throw new Error(`대사 블록 ${blocks.length}개`);
for (const [, canto, body] of blocks) {
  const lines = {};
  let key;
  for (const row of body.split('\n').filter(Boolean)) {
    let m;
    if ((m = row.match(/^(\w+):$/))) lines[(key = m[1])] = [];
    else if ((m = row.match(/^\s+- "(.*)"$/))) lines[key].push(m[1]);
    else throw new Error(`해석 못 함: ${row}`);
  }
  fs.writeFileSync(`public/data/dialogue/${ids[canto - 1]}.json`, JSON.stringify(lines, null, 2) + '\n');
}
