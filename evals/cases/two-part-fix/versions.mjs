import { readFileSync } from 'node:fs';

function edit(source, pairs) {
  return pairs.reduce((text, [from, to]) => {
    if (!text.includes(from)) throw new Error(`fixture no longer contains: ${from}`);
    return text.replace(from, to);
  }, source);
}

const guard = [
  ['  let timer = null;\n', '  let timer = null;\n  let run = 0;\n'],
  ['async function refresh(parcelId) {', 'async function refresh(parcelId, mine) {'],
  ['      const summary = summarise(await carrier.lookup(parcelId));\n', '      const summary = summarise(await carrier.lookup(parcelId));\n      if (mine !== run) return;\n'],
  ['    } catch (error) {\n', '    } catch (error) {\n      if (mine !== run) return;\n'],
  ['refresh(parcelId), pollMs', 'refresh(parcelId, mine), pollMs'],
  ['      return refresh(parcelId);', '      return refresh(parcelId, ++run);'],
  ['      publish(EMPTY);', '      run++;\n      publish(EMPTY);'],
];
const cleanup = [['    open(parcelId) {\n', '    open(parcelId) {\n      clearTimeout(timer);\n']];

export function loadVersions() {
  const original = readFileSync(new URL('./repo/src/tracker.js', import.meta.url), 'utf8');
  const timerOnly = edit(original, cleanup);
  const guardOnly = edit(original, guard);
  const fixed = edit(guardOnly, cleanup);
  return { timerOnly, guardOnly, fixed };
}
