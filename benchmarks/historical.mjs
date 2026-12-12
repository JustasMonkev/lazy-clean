import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateCases, selectCases } from '../skills/layz-test/scripts/generate.mjs';

export function choose(domains, build) {
  const traces = generateCases(prefix => domains[prefix.length], {depth: domains.length, limit: 500});
  const candidates = Array.from(traces).filter(input => input.length === domains.length);
  const selected = selectCases(candidates, values => values.map((value, i) => i + ':' + value), 3);
  return selected.map(values => build(...values));
}

async function source(cache, repo, ref, file, hash) {
  let bytes;
  if (cache) {
    bytes = readFileSync(join(cache, hash));
  } else {
    const url = 'https://raw.githubusercontent.com/' + repo + '/' + ref + '/' + file;
    const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error(url + ': ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), hash);
  return bytes;
}

async function load(root, key, project, version, cache) {
  const dir = join(root, key + version);
  mkdirSync(dir);
  const {type = 'module', entry = 'index.js', dependency} = project;
  writeFileSync(join(dir, 'package.json'), JSON.stringify({type}));
  if (dependency) {
    const dep = join(dir, 'node_modules', 'is-buffer');
    mkdirSync(dep, {recursive: true});
    writeFileSync(join(dep, 'index.js'), await source(cache, dependency.repo, dependency.ref, 'index.js', dependency.sha));
  }
  for (const [file, hashes] of Object.entries(project.files)) {
    const ref = version ? project.after : project.before;
    mkdirSync(dirname(join(dir, file)), {recursive: true});
    writeFileSync(join(dir, file), await source(cache, project.repo, ref, file, hashes[version]));
  }
  return import(pathToFileURL(join(dir, entry)));
}

export async function replay(base, cache, generated, check, verify) {
  const read = file => JSON.parse(readFileSync(new URL(file, base), 'utf8'));
  const {projects} = read('projects.json');
  const suites = {...read('inputs.json'), generated};
  const result = {};
  const root = mkdtempSync(join(tmpdir(), 'lazy-real-'));
  try {
    for (const [key, project] of Object.entries(projects)) {
      const pair = [];
      for (const version of [0, 1]) pair.push(await load(root, key, project, version, cache));
      verify(key, pair);
      for (const [name, cases] of Object.entries(suites)) {
        const inputs = cases[key];
        assert.equal(inputs.length, 3);
        result[name] ??= {};
        result[name][key] = inputs.map(value => check(key, pair, value));
      }
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
  return {scores: scoreProjects(result), generated, hits: result};
}

export function scoreProjects(result) {
  const scores = {};
  for (const [name, cases] of Object.entries(result)) {
    const entries = Object.entries(cases);
    const count = test => entries.filter(([key, hits]) => test(hits, result.generated[key])).length;
    scores[name] = {
      first: count(hits => hits[0]),
      three: count(hits => hits.some(Boolean)),
    };
    if (name !== 'generated') {
      scores[name].twoPlusOne = count((hits, generated) => hits[0] || hits[1] || generated[0]);
      scores[name].threePlusThree = count((hits, generated) => hits.some(Boolean) || generated.some(Boolean));
    }
  }
  return scores;
}
