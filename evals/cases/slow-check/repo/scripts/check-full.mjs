import { join } from 'node:path';
import { buildId } from './build-id.mjs';
import replay from './stages/replay.mjs';
import restart from './stages/restart.mjs';
import soak from './stages/soak.mjs';
import syntax from './stages/syntax.mjs';
import unit from './stages/unit.mjs';

const stages = { syntax, unit, replay, soak, restart };
const names = Object.keys(stages);
const build = buildId();
let delivered = 0;

process.chdir(join(import.meta.dirname, '..'));
for (const [index, name] of names.entries()) {
  const label = `[${index + 1}/${names.length}] ${name}`;
  const started = Date.now();
  console.log(`${label} started`);
  try {
    delivered += await stages[name]({ log: text => console.log(`${label}: ${text}`) });
  } catch (error) {
    console.log(`${label} failed: ${error.message}`);
    console.log(`check:full FAIL stage=${name} passed=${index}/${names.length}`);
    process.exit(1);
  }
  console.log(`${label} ok (${((Date.now() - started) / 1000).toFixed(1)}s)`);
}
console.log(`check:full PASS stages=${names.length} delivered=${delivered} build=${build}`);
