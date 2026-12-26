#!/usr/bin/env node
// Runtime-hook tests for the lazy-clean plugin. Zero dependencies:
//   node tests/hooks.test.mjs                       (from the repo root, no env)
//   LAZY_PLUGIN_ROOT=/path/to/lazy-clean node hooks.test.mjs   (run from anywhere)
//
// Covers the pure surface (lazy-config, lazy-instructions, lazy-runtime) in
// process, and spawns the stdin-driven hooks (lazy-mode-tracker, lazy-subagent,
// edit-check, lazy-activate, lazy-statusline.sh) against a sandboxed
// HOME / CLAUDE_CONFIG_DIR / XDG_CONFIG_HOME. All sandbox state lives in one
// mkdtemp directory that is removed on exit.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { PassThrough } from "node:stream";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));

// Resolve the plugin root from this file's own location (tests/ lives one level
// under it) so `node tests/hooks.test.mjs` works with no environment at all.
function findPluginRoot() {
  const candidates = [];
  if (process.env.LAZY_PLUGIN_ROOT) candidates.push(process.env.LAZY_PLUGIN_ROOT);
  candidates.push(path.join(here, ".."), here, process.cwd());
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "hooks", "lazy-config.js")) &&
        fs.existsSync(path.join(candidate, "skills", "lazy", "SKILL.md"))) {
      // realpath so a symlinked checkout does not confuse the orphan-copy test.
      return fs.realpathSync(candidate);
    }
  }
  throw new Error("plugin root not found; run from the repo or set LAZY_PLUGIN_ROOT");
}

const ROOT = findPluginRoot();
const HOOKS = path.join(ROOT, "hooks");
const SKILL_MD = path.join(ROOT, "skills", "lazy", "SKILL.md");

let failures = 0;
let passes = 0;

function ok(description, condition, detail = "") {
  if (condition) {
    passes += 1;
    console.log(`ok   ${description}`);
  } else {
    failures += 1;
    console.error(`FAIL ${description}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq(description, actual, expected) {
  let same;
  try {
    assert.deepEqual(actual, expected);
    same = true;
  } catch {
    same = false;
  }
  ok(description, same, `got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
}

// --- sandbox -----------------------------------------------------------------

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-hooks-test-"));
const cleanup = () => fs.rmSync(SANDBOX, { recursive: true, force: true });
process.on("exit", cleanup);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => { cleanup(); process.exit(130); });
}

function freshHome(name) {
  const home = path.join(SANDBOX, name);
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.mkdirSync(path.join(home, ".config"), { recursive: true });
  return {
    home,
    env: {
      HOME: home,
      USERPROFILE: home,
      CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
      XDG_CONFIG_HOME: path.join(home, ".config"),
    },
    flag: path.join(home, ".claude", ".lazy-active"),
    config: path.join(home, ".config", "lazy", "config.json"),
    settings: path.join(home, ".claude", "settings.json"),
  };
}

// Mirrors lazy-runtime's naming: a readable prefix plus a digest of the WHOLE
// id, because sanitizing alone let `a/b` and `a:b` share one file.
function qoderStateFile(id) {
  const readable = String(id).replace(/[^\w.-]/gu, "_").slice(0, 32);
  const digest = createHash("sha256").update(String(id)).digest("hex").slice(0, 16);
  return `.lazy-active-${readable}-${digest}`;
}

function writeConfig(box, text) {
  fs.mkdirSync(path.dirname(box.config), { recursive: true });
  fs.writeFileSync(box.config, text);
}

// Hook env starts from a scrubbed base so the developer's own shell can't leak in.
const SCRUBBED = [
  "LAZY_DEFAULT_MODE", "LAZY_HIDE_STATUS", "LAZY_SUBAGENT_MATCHER",
  "COPILOT_PLUGIN_DATA", "PLUGIN_DATA", "QODER_SESSION_ID", "CLAUDE_PLUGIN_ROOT",
  "CLAUDE_CONFIG_DIR", "XDG_CONFIG_HOME", "APPDATA",
];

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of SCRUBBED) delete env[key];
  return { ...env, ...extra };
}

const requestedWorkers = Number(process.env.LAZY_TEST_WORKERS);
const cpuBudget = Number.isInteger(requestedWorkers) && requestedWorkers > 0
  ? requestedWorkers
  : (typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length) || 1;
const CONCURRENCY = Math.max(1, Math.min(cpuBudget, 10));
let homeSeq = 0;
function uniqueHome(prefix) {
  homeSeq += 1;
  return freshHome(`${prefix}-${homeSeq}`);
}

function spawnAsync(command, args, { input, env, cwd, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env,
      cwd,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.stdin.on("error", () => {});
    child.on("error", (err) => finish(err));
    child.on("close", (status, signal) => finish(null, { status: timedOut ? null : status, signal, stdout, stderr }));
    if (input !== undefined && input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}

function runHookAsync(script, payload, extraEnv = {}, opts = {}) {
  return spawnAsync(process.execPath, [path.join(HOOKS, script)], {
    input: payload === null ? undefined : payload,
    env: baseEnv(extraEnv),
    timeout: 20000,
    ...opts,
  });
}

const priorityTasks = [];
const asyncTasks = [];
const postTasks = [];
const queuePriority = (fn) => priorityTasks.push(fn);
const queueTask = (fn) => asyncTasks.push(fn);

async function runPool(tasks, limit = CONCURRENCY) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const index = cursor;
      cursor += 1;
      await tasks[index]();
    }
  });
  await Promise.all(workers);
}

// Runs a hook with data written to stdin but the pipe left OPEN (no EOF) — the
// Windows PowerShell-wrapper case (#443) the 1s fallback timer exists for.
function runHookNoEof(script, payload, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HOOKS, script)], {
      stdio: ["pipe", "pipe", "pipe"],
      env: baseEnv(extraEnv),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.stdin.write(payload); // deliberately no end()
    child.stdin.on("error", () => {});
    const killer = setTimeout(() => child.kill("SIGKILL"), 10000);
    const started = Date.now();
    child.on("close", (status, signal) => {
      clearTimeout(killer);
      resolve({ status, signal, stdout, stderr, ms: Date.now() - started });
    });
  });
}

function parses(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    // The throw IS the answer: this predicate asks whether the text parses.
    return false;
  }
}

// --- hook input --------------------------------------------------------------

for (const { name, chunks, expected, fallback, waitForEnd, finishEvent } of [
  { name: "complete object", chunks: ['{"session_id":"A"}'], expected: { session_id: "A" } },
  { name: "chunked BOM object", chunks: ['\uFEFF{', '"nested":{"text":"}\\\""},', '"off":false,"zero":0,"empty":""}  \n'],
    expected: { nested: { text: '}"' }, off: false, zero: 0, empty: "" } },
  { name: "split escape", chunks: ['{"text":"brace } and quote \\', '" and slash \\', '\\","array":[{},{}]}'],
    expected: { text: 'brace } and quote " and slash \\', array: [{}, {}] } },
  { name: "empty input", chunks: [], expected: null, fallback: true },
  { name: "partial object", chunks: ['{"session_id":'], expected: null, fallback: true },
  { name: "malformed object", chunks: ['{oops}'], expected: null, fallback: true },
  { name: "non-object input", chunks: ['[]'], expected: null, fallback: true },
  { name: "edit object waits for EOF", chunks: ['{"tool_input":{"file_path":"app.ts"}}'],
    expected: { tool_input: { file_path: "app.ts" } }, fallback: true, waitForEnd: true, finishEvent: "end" },
  { name: "edit object tolerates BOM", chunks: ['\uFEFF{"off":false,"zero":0,"empty":""}'],
    expected: { off: false, zero: 0, empty: "" }, fallback: true, waitForEnd: true, finishEvent: "end" },
  { name: "edit rejects trailing data", chunks: ['{"tool_input":{}}', 'garbage'],
    expected: null, fallback: true, waitForEnd: true, finishEvent: "end" },
  { name: "edit object survives an open pipe", chunks: ['{"tool_input":{}}'],
    expected: { tool_input: {} }, fallback: true, waitForEnd: true },
  { name: "edit partial input on stream error", chunks: ['{"tool_input":'],
    expected: null, fallback: true, waitForEnd: true, finishEvent: "error" },
  { name: "edit rejects oversized UTF-8 input", chunks: ['{"pad":"' + 'é'.repeat(16_000_000) + '"}'],
    expected: null, waitForEnd: true },
]) {
  const stdin = new PassThrough();
  let timeout;
  let cleared = false;
  const context = {
    process: { stdin }, Buffer, module: { exports: {} },
    setTimeout(callback) { timeout = callback; return { unref() {} }; },
    clearTimeout() { cleared = true; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(HOOKS, "lazy-input.js"), "utf8"), context);
  const received = [];
  context.module.exports.readHookInput((data) => received.push(data), { waitForEnd });
  for (const [index, chunk] of chunks.entries()) {
    stdin.write(chunk);
    if (index < chunks.length - 1) eq(`${name}: waits for the remaining chunks`, received.length, 0);
  }
  eq(`${name}: callback count before timeout or EOF`, received.length, fallback ? 0 : 1);
  if (fallback) {
    if (finishEvent) stdin.emit(finishEvent);
    else timeout();
  }
  eq(`${name}: parsed payload`, JSON.stringify(received), JSON.stringify([expected]));
  ok(`${name}: clears timer and destroys stdin`, cleared && stdin.destroyed);
  eq(`${name}: removes input listeners`, ["data", "end", "error"].map((event) => stdin.listenerCount(event)), [0, 0, 0]);
  timeout();
  eq(`${name}: completes only once`, received.length, 1);
}

// --- lazy-config -------------------------------------------------------------

const config = require(path.join(HOOKS, "lazy-config.js"));

function withEnv(vars, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const cfgBox = freshHome("config");
const CFG_ENV = { ...cfgBox.env, LAZY_DEFAULT_MODE: undefined, LAZY_HIDE_STATUS: undefined };

function defaultModeWith({ env, file }) {
  if (file === null) fs.rmSync(cfgBox.config, { force: true });
  else writeConfig(cfgBox, file);
  return withEnv({ ...CFG_ENV, LAZY_DEFAULT_MODE: env }, () => config.getDefaultMode());
}

eq("getDefaultMode falls back to full", defaultModeWith({ env: undefined, file: null }), "full");
eq("getDefaultMode reads env", defaultModeWith({ env: "ultra", file: null }), "ultra");
eq("getDefaultMode lowercases env", defaultModeWith({ env: "ULTRA", file: null }), "ultra");
eq("getDefaultMode trims env", defaultModeWith({ env: "  ultra  ", file: null }), "ultra");
eq("getDefaultMode trims tabs/newlines in env", defaultModeWith({ env: "\tULTRA\n", file: null }), "ultra");
eq("getDefaultMode ignores a whitespace-only env", defaultModeWith({ env: "   ", file: null }), "full");
eq("getDefaultMode rejects review from env", defaultModeWith({ env: "review", file: null }), "full");
eq("getDefaultMode rejects garbage env", defaultModeWith({ env: "; rm -rf /", file: null }), "full");
eq("getDefaultMode ignores empty env", defaultModeWith({ env: "", file: null }), "full");

eq("config file supplies default", defaultModeWith({ env: undefined, file: '{"defaultMode":"lite"}' }), "lite");
// Same trim as the env path: the file is hand-editable, and " ultra "
// silently fell back to full.
eq("padded config value is trimmed", defaultModeWith({ env: undefined, file: '{"defaultMode":" ultra "}' }), "ultra");
eq("config file BOM is stripped", defaultModeWith({ env: undefined, file: '\uFEFF{"defaultMode":"ultra"}' }), "ultra");
eq("invalid JSON config falls back", defaultModeWith({ env: undefined, file: "{defaultMode: ultra" }), "full");
eq("array config falls back", defaultModeWith({ env: undefined, file: '["ultra"]' }), "full");
eq("null config falls back", defaultModeWith({ env: undefined, file: "null" }), "full");
eq("non-string defaultMode falls back", defaultModeWith({ env: undefined, file: '{"defaultMode":5}' }), "full");
eq("review rejected as a stored default", defaultModeWith({ env: undefined, file: '{"defaultMode":"review"}' }), "full");
eq("env beats config file", defaultModeWith({ env: "ultra", file: '{"defaultMode":"lite"}' }), "ultra");
eq("padded env still beats config file", defaultModeWith({ env: " ultra ", file: '{"defaultMode":"lite"}' }), "ultra");

// truthiness tables
for (const [value, expected] of [["1", true], ["true", true], ["yes", true], ["banana", true],
  ["0", false], ["false", false], ["FALSE", false], ["False", false], ["no", false], ["No", false],
  ["", false], ["   ", false], [" 0 ", false], [" 1 ", true]]) {
  eq(`getHideStatus env ${JSON.stringify(value)}`,
    withEnv({ ...CFG_ENV, LAZY_HIDE_STATUS: value }, () => config.getHideStatus()), expected);
}
writeConfig(cfgBox, '{"hideStatus":true}');
eq("getHideStatus reads config true", withEnv(CFG_ENV, () => config.getHideStatus()), true);
writeConfig(cfgBox, '{"hideStatus":1}');
eq("getHideStatus requires strict true in config", withEnv(CFG_ENV, () => config.getHideStatus()), false);
writeConfig(cfgBox, '{"hideStatus":true}');
eq("env 0 overrides config true", withEnv({ ...CFG_ENV, LAZY_HIDE_STATUS: "0" }, () => config.getHideStatus()), false);
eq("an env var set to empty overrides config true",
  withEnv({ ...CFG_ENV, LAZY_HIDE_STATUS: "" }, () => config.getHideStatus()), false);

// isShellSafe
for (const good of ["/home/user/lazy-clean", "/Users/a b/plugins/lazy", "C:\\Users\\me\\.claude",
  "~/x", "/x/lazy-clean-1.2.3", "/Users/José/.claude", "/用户/lazy", "/x/Ünïcödé_1.2"]) {
  ok(`isShellSafe allows ${JSON.stringify(good)}`, config.isShellSafe(good) === true);
}
for (const bad of ["/tmp/a;rm -rf /", "/tmp/a$(id)", "/tmp/`id`", "/tmp/a&b", "/tmp/it's", '/tmp/a"b',
  "/tmp/a|b", "/tmp/a>b", "/tmp/ok\n", "/tmp/ok\nrm -rf /", "/tmp/a\tb", "", "/tmp/a\0b", "/tmp/emoji😀"]) {
  ok(`isShellSafe rejects ${JSON.stringify(bad)}`, config.isShellSafe(bad) === false);
}
ok("isShellSafe rejects non-strings", config.isShellSafe(undefined) === false && config.isShellSafe(5) === false);

// isDeactivationCommand
for (const yes of ["stop lazy", "STOP LAZY.", "  Normal Mode!!  ", "normal mode", "stop lazy?!", "normal mode\n"]) {
  ok(`isDeactivationCommand ${JSON.stringify(yes)}`, config.isDeactivationCommand(yes) === true);
}
for (const no of ["add a normal mode toggle", "stop lazy please", "please stop lazy", "stop  lazy",
  "", null, undefined, 42, "stop laziness"]) {
  ok(`isDeactivationCommand rejects ${JSON.stringify(no)}`, config.isDeactivationCommand(no) === false);
}

// normalizers
eq("normalizeMode trims + lowercases", config.normalizeMode("  ULTRA  "), "ultra");
eq("normalizeMode rejects review", config.normalizeMode("review"), null);
eq("normalizePersistedMode accepts both", [config.normalizePersistedMode("lite"), config.normalizePersistedMode("review"), config.normalizePersistedMode("x")], ["lite", "review", null]);

// writeDefaultMode
const writeBox = freshHome("write");
withEnv(writeBox.env, () => {
  eq("writeDefaultMode normalizes", config.writeDefaultMode(" ULTRA "), "ultra");
  eq("writeDefaultMode persisted", JSON.parse(fs.readFileSync(writeBox.config, "utf8")).defaultMode, "ultra");
  eq("writeDefaultMode rejects review", config.writeDefaultMode("review"), null);
  eq("writeDefaultMode rejects garbage", config.writeDefaultMode("banana"), null);
  eq("writeDefaultMode rejects non-string", config.writeDefaultMode(5), null);
  eq("rejected write leaves config untouched", JSON.parse(fs.readFileSync(writeBox.config, "utf8")).defaultMode, "ultra");

  writeConfig(writeBox, '{"hideStatus":true,"unrelated":"keep"}');
  config.writeDefaultMode("lite");
  eq("writeDefaultMode preserves other keys",
    JSON.parse(fs.readFileSync(writeBox.config, "utf8")),
    { hideStatus: true, unrelated: "keep", defaultMode: "lite" });

  writeConfig(writeBox, "[1,2,3]");
  config.writeDefaultMode("full");
  eq("writeDefaultMode repairs an array config", JSON.parse(fs.readFileSync(writeBox.config, "utf8")), { defaultMode: "full" });

  writeConfig(writeBox, "not json at all");
  eq("writeDefaultMode repairs a corrupt config", config.writeDefaultMode("lite"), "lite");
  eq("repaired config persists the default", JSON.parse(fs.readFileSync(writeBox.config, "utf8")), { defaultMode: "lite" });
});

// Unwritable config location: mkdir/write throws so the caller can report it.
const notADir = path.join(SANDBOX, "not-a-dir");
fs.writeFileSync(notADir, "");
withEnv({ ...writeBox.env, XDG_CONFIG_HOME: notADir }, () => {
  let threw = null;
  try { config.writeDefaultMode("ultra"); } catch (e) { threw = e.code; }
  ok("writeDefaultMode throws on an unwritable config dir",
    typeof threw === "string" && /^E[A-Z]+$/u.test(threw), String(threw));
});

// --- lazy-instructions -------------------------------------------------------

const instructions = require(path.join(HOOKS, "lazy-instructions.js"));
const skillBody = fs.readFileSync(SKILL_MD, "utf8");

// Wording-independent view of SKILL.md: a line is mode-keyed if it is an
// intensity table row or a quoted worked example whose label is a runtime mode.
// Spec: frontmatter and maintainer-only HTML comments are stripped, mode-keyed
// lines are filtered, and everything else survives verbatim.
const bodyLines = skillBody
  .replace(/^---[\s\S]*?---\s*/, "")
  .replace(/<!--[\s\S]*?-->\n?/g, "")
  .split(/\r?\n/);
const rowMode = (line) => {
  const m = line.match(/^\|\s*\*\*(.+?)\*\*\s*\|/);
  return m ? config.normalizeMode(m[1].trim()) : null;
};
const exampleMode = (line) => {
  const m = line.match(/^-\s*([^:]+):\s*"/);
  return m ? config.normalizeMode(m[1].trim()) : null;
};
const keyedMode = (line) => rowMode(line) || exampleMode(line);
const tableRows = (text) => text.split("\n").filter(rowMode).map(rowMode);
const exampleRows = (text) => text.split("\n").filter(exampleMode).map(exampleMode);

ok("frontmatter and HTML comments are stripped",
  !instructions.filterSkillBodyForMode(skillBody, "full").includes("<!--") &&
  !instructions.filterSkillBodyForMode("---\nname: x\n---\nbody\n", "full").includes("name: x"));
ok("SKILL.md still has mode-keyed rows and examples to filter",
  new Set(tableRows(skillBody)).size === 3 && new Set(exampleRows(skillBody)).size === 3);

for (const mode of ["lite", "full", "ultra"]) {
  const out = instructions.filterSkillBodyForMode(skillBody, mode);
  eq(`filter keeps only the ${mode} table row`, tableRows(out), [mode]);
  eq(`filter keeps only the ${mode} worked example`, exampleRows(out), [mode]);
  // Every line that is not mode-keyed must survive byte-for-byte, in order —
  // this is the "ordinary bullets and table headers survive" invariant.
  eq(`filter drops nothing else in ${mode}`, out.split("\n"),
    bodyLines.filter((l) => (keyedMode(l) ? keyedMode(l) === mode : true)));
  ok(`filter keeps the intensity table header in ${mode}`, /^\|\s*Level\s*\|/m.test(out));
  ok(`filter strips frontmatter in ${mode}`, !out.includes("argument-hint:"));
  ok(`filter keeps prose headings in ${mode}`, out.includes("## The ladder") && out.includes("## Intensity"));
}
eq("filter treats an unknown mode as full", tableRows(instructions.filterSkillBodyForMode(skillBody, "banana")), ["full"]);
eq("filter treats review as full (review is not a runtime level)", tableRows(instructions.filterSkillBodyForMode(skillBody, "review")), ["full"]);
eq("filter treats undefined as full", tableRows(instructions.filterSkillBodyForMode(skillBody, undefined)), ["full"]);
eq("filter tolerates an empty body", instructions.filterSkillBodyForMode("", "full"), "");

// A rule bullet that merely starts with a mode word must survive every mode.
const synthetic = [
  "- Full: this is prose, not a worked example, and must never be dropped.",
  '- lite: "a real worked example"',
  '- ultra: "another worked example"',
  "| **lite** | row |",
  "| **not-a-mode** | row |",
].join("\n");
const syntheticFull = instructions.filterSkillBodyForMode(synthetic, "full");
ok("unquoted mode-word bullet survives in another mode", syntheticFull.includes("- Full: this is prose"));
ok("quoted worked example for another mode is dropped", !syntheticFull.includes("a real worked example"));
ok("table row whose label is not a mode always survives", syntheticFull.includes("| **not-a-mode** | row |"));

// off is not a level anyone can be instructed in: no header, no orphaned table.
eq("getLazyInstructions(off) is empty", instructions.getLazyInstructions("off"), "");
eq("getSubagentInstructions(off) is empty", instructions.getSubagentInstructions("off"), "");
eq("getLazyInstructions(OFF) is empty too", instructions.getLazyInstructions("  OFF  "), "");

// review is an independent mode: a pointer, not a filtered body.
ok("getLazyInstructions(review) returns the pointer",
  instructions.getLazyInstructions("review") === "LAZY MODE ACTIVE — level: review. Behavior defined by /lazy-review skill.");
ok("getSubagentInstructions(review) returns the pointer",
  instructions.getSubagentInstructions("review") === "LAZY MODE ACTIVE — level: review. Behavior defined by /lazy-review skill.");

for (const mode of ["lite", "full", "ultra"]) {
  const full = instructions.getLazyInstructions(mode);
  const sub = instructions.getSubagentInstructions(mode);
  ok(`getLazyInstructions(${mode}) headers the level`, full.startsWith(`LAZY MODE ACTIVE — level: ${mode}\n`));
  ok(`getLazyInstructions(${mode}) uses SKILL.md`, full.includes("## Intensity"));
  eq(`subagents receive the same compact rules in ${mode}`, sub, full);
  ok(`core prompt stays below 700 words in ${mode}`, full.split(/\s+/u).length < 700);
  ok(`risk-check reference resolves in ${mode}`, full.includes(path.join(ROOT, "skills/lazy/references/risk-checks.md")));
  const simplificationReference = path.join(ROOT, "skills/lazy/references/simplification-checks.md");
  ok(`simplification reference is readable in ${mode}`,
    full.includes(`(<${simplificationReference}>)`) && fs.existsSync(simplificationReference));
  ok(`checker path resolves in ${mode}`, full.includes(path.join(ROOT, "skills/slop-check/scripts/check.mjs")));
}
ok("getLazyInstructions(garbage) degrades to full", instructions.getLazyInstructions("banana").startsWith("LAZY MODE ACTIVE — level: full"));

// Missing SKILL.md must fall back to the built-in ruleset, not throw.
const orphan = path.join(SANDBOX, "orphan-plugin");
fs.mkdirSync(orphan, { recursive: true });
fs.cpSync(HOOKS, path.join(orphan, "hooks"), { recursive: true, dereference: true });
const orphanInstructions = require(path.join(orphan, "hooks", "lazy-instructions.js"));
const fallback = orphanInstructions.getLazyInstructions("ultra");
ok("missing SKILL.md falls back cleanly", fallback.startsWith("LAZY MODE ACTIVE — level: ultra") && fallback.includes("## The ladder"));
ok("fallback carries no SKILL.md-only text", !fallback.includes("## Intensity"));
// A damaged install injects the fallback instead, so it shares the core budget.
for (const mode of ["lite", "full", "ultra"]) {
  const words = instructions.getFallbackInstructions(mode).split(/\s+/u).length;
  ok(`fallback prompt stays below 700 words in ${mode}`, words < 700, String(words));
  ok(`fallback keeps cleanup on every exit path in ${mode}`,
    /success, failure, cancellation, and partial setup/u.test(instructions.getFallbackInstructions(mode).replace(/\s+/gu, " ")));
}
ok("missing SKILL.md preserves concrete simplification checks",
  /infer obvious local types/.test(fallback) &&
  /normalize overloaded arguments once/.test(fallback) &&
  /throwing only to catch them locally/.test(fallback) &&
  /Match error and\s+cancellation semantics/.test(fallback) &&
  /Preserve encoding\s+and buffer ownership/.test(fallback));
eq("missing SKILL.md still yields nothing for off", orphanInstructions.getLazyInstructions("off"), "");

// --- lazy-runtime (env is read at module load, so probe in child processes) ---

const RUNTIME_PROBE = path.join(SANDBOX, "runtime-probe.cjs");
fs.writeFileSync(RUNTIME_PROBE, `
const r = require(${JSON.stringify(path.join(HOOKS, "lazy-runtime.js"))});
const out = { isCopilot: r.isCopilot, isCodex: r.isCodex, isQoder: r.isQoder };
if (process.env.PROBE_SET) { r.setMode(process.env.PROBE_SET); out.read = r.readMode(); }
if (process.env.PROBE_WRITE) r.writeHookOutput(process.env.PROBE_EVENT, process.env.PROBE_CTX || '');
else process.stdout.write(JSON.stringify(out));
`);

async function probeRuntime(env) {
  const res = await spawnAsync(process.execPath, [RUNTIME_PROBE], { env: baseEnv(env), timeout: 20000 });
  return { out: res.stdout, status: res.status };
}

const rtBox = freshHome("runtime");
const codexDir = path.join(rtBox.home, "codexdata");
const copilotDir = path.join(rtBox.home, "copilotdata");
fs.mkdirSync(codexDir, { recursive: true });
fs.mkdirSync(copilotDir, { recursive: true });

async function platformOf(env) {
  const { isCopilot, isCodex, isQoder } = JSON.parse((await probeRuntime({ ...rtBox.env, ...env })).out);
  return isCopilot ? "copilot" : isCodex ? "codex" : isQoder ? "qoder" : "native";
}

for (const [label, env, expected] of [
  ["platform: bare env is native", {}, "native"],
  ["platform: PLUGIN_DATA is codex", { PLUGIN_DATA: codexDir }, "codex"],
  ["platform: COPILOT_PLUGIN_DATA is copilot", { COPILOT_PLUGIN_DATA: copilotDir }, "copilot"],
  ["platform: QODER_SESSION_ID is qoder", { QODER_SESSION_ID: "q" }, "qoder"],
  ["platform: copilot beats codex", { COPILOT_PLUGIN_DATA: copilotDir, PLUGIN_DATA: codexDir }, "copilot"],
  ["platform: codex beats qoder", { PLUGIN_DATA: codexDir, QODER_SESSION_ID: "q" }, "codex"],
  ["platform: copilot beats qoder", { COPILOT_PLUGIN_DATA: copilotDir, QODER_SESSION_ID: "q" }, "copilot"],
  ["vscode-copilot root \"/x/.vscode/agent-plugins/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/.vscode/agent-plugins/lazy" }, "copilot"],
  ["vscode-copilot root \"/x/.VSCode/agent-plugins/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/.VSCode/agent-plugins/lazy" }, "copilot"],
  ["vscode-copilot root \"C:\\\\Users\\\\me\\\\.vscode\\\\agent-plugins\\\\lazy\"", { CLAUDE_PLUGIN_ROOT: "C:\\Users\\me\\.vscode\\agent-plugins\\lazy" }, "copilot"],
  ["vscode-copilot root \"/x/.vscode-server/agent-plugins/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/.vscode-server/agent-plugins/lazy" }, "copilot"],
  ["vscode-copilot root \"/x/agent-plugins/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/agent-plugins/lazy" }, "native"],
  ["vscode-copilot root \"/x/.vscode/plugins/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/.vscode/plugins/lazy" }, "native"],
  ["vscode-copilot root \"/x/agent-plugins-extra/.vscode/lazy\"", { CLAUDE_PLUGIN_ROOT: "/x/agent-plugins-extra/.vscode/lazy" }, "native"],
  ["vscode-copilot root \"\"", { CLAUDE_PLUGIN_ROOT: "" }, "native"],
  ["vscode root beats PLUGIN_DATA", { CLAUDE_PLUGIN_ROOT: "/x/.vscode/agent-plugins/l", PLUGIN_DATA: codexDir }, "copilot"],
]) {
  queueTask(async () => {
    eq(label, await platformOf(env), expected);
  });
}

async function stateFileFor(env) {
  const box = uniqueHome("state");
  fs.mkdirSync(path.join(box.home, "codexdata"), { recursive: true });
  fs.mkdirSync(path.join(box.home, "copilotdata"), { recursive: true });
  const resolved = Object.fromEntries(Object.entries(env).map(([k, v]) =>
    [k, typeof v === "string" ? v.replace("<HOME>", box.home) : v]));
  await probeRuntime({ ...box.env, ...resolved, PROBE_SET: "ultra" });
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.startsWith(".lazy-active")) found.push(path.relative(box.home, p));
    }
  };
  walk(box.home);
  return found;
}

for (const [label, env, expected] of [
  ["state file: native lives in CLAUDE_CONFIG_DIR", {}, [path.join(".claude", ".lazy-active")]],
  ["state file: codex lives in PLUGIN_DATA", { PLUGIN_DATA: "<HOME>/codexdata" }, [path.join("codexdata", ".lazy-active")]],
  ["state file: copilot lives in COPILOT_PLUGIN_DATA", { COPILOT_PLUGIN_DATA: "<HOME>/copilotdata" }, [path.join("copilotdata", ".lazy-active")]],
  ["state file: vscode copilot falls back to the claude dir", { CLAUDE_PLUGIN_ROOT: "/x/.vscode/agent-plugins/l" }, [path.join(".claude", ".lazy-active")]],
  ["state file: qoder lives in ~/.qoder, keyed by session", { QODER_SESSION_ID: "q" }, [path.join(".qoder", qoderStateFile("q"))]],
  ["state file: a qoder session id cannot escape its directory", { QODER_SESSION_ID: "../../etc/x" }, [path.join(".qoder", qoderStateFile("../../etc/x"))]],
]) {
  queueTask(async () => {
    eq(label, await stateFileFor(env), expected);
  });
}
ok("state file: a qoder session id stays inside .qoder",
  !qoderStateFile("../../etc/x").includes("/") && !qoderStateFile("../../etc/x").includes("\\"),
  qoderStateFile("../../etc/x"));
// Sanitizing alone collided: `a/b` and `a:b` both became `a_b`, which put two
// sessions back on one file — the leak this naming exists to prevent.
ok("state file: ids that sanitize alike do not collide",
  qoderStateFile("a/b") !== qoderStateFile("a:b"), qoderStateFile("a/b"));
ok("state file: ids sharing a long prefix do not collide",
  qoderStateFile(`${"x".repeat(64)}A`) !== qoderStateFile(`${"x".repeat(64)}B`), "prefix collision");
eq("state file: the same id is always the same file", qoderStateFile("sess"), qoderStateFile("sess"));

// setMode / readMode / clearMode round-trip and read failure modes. readMode
// validates: the flag file is hand-editable, so anything that is not a level
// must reach callers as null (no persisted level) rather than verbatim.
const stateBox = freshHome("modestate");
withEnv(stateBox.env, () => {
  delete require.cache[require.resolve(path.join(HOOKS, "lazy-runtime.js"))];
  delete require.cache[require.resolve(path.join(HOOKS, "lazy-config.js"))];
  const rt = require(path.join(HOOKS, "lazy-runtime.js"));
  rt.setMode("lite");
  eq("readMode round-trips setMode", rt.readMode(), "lite");
  for (const [content, expected] of [
    ["ultra\n", "ultra"],
    ["  ULTRA  ", "ultra"],
    ["review", "review"],
    ["off", "off"],
    ["banana", null],
    ["banana; rm -rf /", null],
    ["\u001b[31mEVIL\u001b[0m", null],
    ["lite\nsecond line", null],
    ["   \n\n", null],
    ["", null],
  ]) {
    fs.writeFileSync(stateBox.flag, content);
    eq(`readMode(${JSON.stringify(content)})`, rt.readMode(), expected);
  }
  // Bounded like both statuslines already were. This runs on every subagent
  // start, and reading a bloated hand-edited file cost 1.1s and 400MB of RSS
  // before rejecting it as invalid anyway. 4096 is the same number they use.
  fs.writeFileSync(stateBox.flag, " ".repeat(4090) + "ultra");
  eq("readMode still reads a file just under the cap", rt.readMode(), "ultra");
  fs.writeFileSync(stateBox.flag, "ultra" + " ".repeat(8192));
  const started = Date.now();
  eq("readMode rejects a file over the cap without reading it", rt.readMode(), null);
  fs.writeFileSync(stateBox.flag, "x".repeat(64 * 1024 * 1024));
  const bigStarted = Date.now();
  const bigResult = rt.readMode();
  const bigElapsed = Date.now() - bigStarted;
  eq("readMode rejects a 64MB flag file", bigResult, null);
  ok(`readMode does not allocate a 64MB flag file (${bigElapsed}ms)`, bigElapsed < 250, `${bigElapsed}ms`);
  ok("the over-cap rejection is not slow either", Date.now() - started < 2000);

  rt.setMode("ultra");
  rt.clearMode();
  eq("clearMode removes the flag", rt.readMode(), null);
  rt.clearMode();
  eq("clearMode is idempotent", rt.readMode(), null);
  fs.mkdirSync(stateBox.flag, { recursive: true });
  eq("readMode survives a directory in place of the flag", rt.readMode(), null);
  fs.rmdirSync(stateBox.flag);
  eq("readMode returns null when absent", rt.readMode(), null);
});

async function hookOutput(env, event, ctx) {
  return (await probeRuntime({ ...rtBox.env, ...env, PROBE_WRITE: "1", PROBE_EVENT: event, PROBE_CTX: ctx })).out;
}
queueTask(async () => eq("native SessionStart writes raw stdout", await hookOutput({}, "SessionStart", "CTX"), "CTX"));
queueTask(async () => eq("native UserPromptSubmit writes raw stdout", await hookOutput({}, "UserPromptSubmit", "CTX"), "CTX"));
queueTask(async () => eq("native SubagentStart writes hookSpecificOutput JSON",
  JSON.parse(await hookOutput({}, "SubagentStart", "CTX")),
  { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: "CTX" } }));
queueTask(async () => eq("native SubagentStart still emits JSON with empty context",
  JSON.parse(await hookOutput({}, "SubagentStart", "")),
  { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: "" } }));
queueTask(async () => eq("copilot SessionStart uses bare additionalContext",
  JSON.parse(await hookOutput({ COPILOT_PLUGIN_DATA: copilotDir }, "SessionStart", "CTX")), { additionalContext: "CTX" }));
queueTask(async () => eq("copilot ignores non-SessionStart events",
  JSON.parse(await hookOutput({ COPILOT_PLUGIN_DATA: copilotDir }, "SubagentStart", "CTX")), {}));
queueTask(async () => eq("copilot emits {} for empty SessionStart context",
  JSON.parse(await hookOutput({ COPILOT_PLUGIN_DATA: copilotDir }, "SessionStart", "")), {}));
for (const [name, env] of [["codex", { PLUGIN_DATA: codexDir }], ["qoder", { QODER_SESSION_ID: "q" }]]) {
  for (const event of ["SessionStart", "SubagentStart", "UserPromptSubmit"]) {
    queueTask(async () => eq(`${name} ${event} uses hookSpecificOutput`, JSON.parse(await hookOutput(env, event, "CTX")),
      { hookSpecificOutput: { hookEventName: event, additionalContext: "CTX" } }));
  }
  queueTask(async () => eq(`${name} emits {} with no context`, JSON.parse(await hookOutput(env, "SessionStart", "")), {}));
}

async function trackIn(box, prompt, { flag, config: cfg, env } = {}) {
  const target = env && env.QODER_SESSION_ID
    ? path.join(box.home, ".qoder", qoderStateFile(env.QODER_SESSION_ID))
    : box.flag;
  if (flag !== undefined) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (flag === null) fs.rmSync(target, { force: true });
    else fs.writeFileSync(target, flag);
  }
  if (cfg === null) fs.rmSync(box.config, { force: true });
  else if (cfg !== undefined) writeConfig(box, cfg);
  const res = await runHookAsync("lazy-mode-tracker.js", typeof prompt === "string" ? prompt : JSON.stringify(prompt), { ...box.env, ...env });
  return {
    ...res,
    flag: fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null,
    config: fs.existsSync(box.config) ? JSON.parse(fs.readFileSync(box.config, "utf8")) : null,
  };
}
const trackIsolated = (prompt, opts = {}) => trackIn(uniqueHome("tracker"), prompt, opts);

queueTask(async () => {
  const box = uniqueHome("tracker-switches");
  let r = await trackIn(box, { prompt: "/lazy ultra" }, { flag: null, config: null });
  eq("/lazy ultra sets the flag", [r.status, r.flag, r.stdout], [0, "ultra", "LAZY MODE CHANGED — level: ultra"]);
  r = await trackIn(box, { prompt: "/LAZY LITE" });
  eq("/lazy is case-insensitive", [r.flag, r.stdout], ["lite", "LAZY MODE CHANGED — level: lite"]);
  r = await trackIn(box, { prompt: "@lazy ultra" });
  eq("@lazy switches mode", r.flag, "ultra");
  r = await trackIn(box, { prompt: "$lazy lite" });
  eq("$lazy switches mode", r.flag, "lite");
  r = await trackIn(box, { prompt: "/lazy:lazy ultra" });
  eq("/lazy:lazy (namespaced) switches mode", r.flag, "ultra");
  r = await trackIn(box, { prompt: "/lazy-review" });
  eq("/lazy-review emits the review pointer without switching",
    [r.flag, r.stdout], ["ultra", "LAZY MODE ACTIVE — level: review. Behavior defined by /lazy-review skill."]);
  r = await trackIn(box, { prompt: "/lazy:lazy-review" });
  eq("/lazy:lazy-review does not switch either", r.flag, "ultra");
  r = await trackIn(box, { prompt: "/lazy off" });
  eq("/lazy off clears the flag", [r.flag, r.stdout], [null, "LAZY MODE OFF"]);
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: "ultra", config: null });
  eq("/lazy reports the live level", [r.flag, r.stdout], ["ultra", "LAZY MODE ACTIVE — level: ultra"]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: "review", config: null });
  eq("/lazy reports review", r.stdout, "LAZY MODE ACTIVE — level: review");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: null, config: '{"defaultMode":"lite"}' });
  eq("/lazy with no flag says OFF instead of claiming the default",
    [r.flag, r.stdout], [null, "LAZY MODE OFF — start with /lazy lite|full|ultra."]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: null, config: '{"defaultMode":"off"}' });
  ok("/lazy never announces ACTIVE — level: off", !r.stdout.includes("ACTIVE — level: off"));
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: "banana", config: null });
  eq("/lazy treats an invalid flag as off", r.stdout, "LAZY MODE OFF — start with /lazy lite|full|ultra.");
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy utra" }, { flag: "ultra", config: '{"defaultMode":"full"}' });
  eq("/lazy <typo> keeps the current mode and explains",
    [r.flag, r.stdout], ["ultra", 'LAZY: unknown level "utra" — use lite|full|ultra|off.']);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy utra" }, { flag: "ultra", config: '{"defaultMode":"off"}' });
  eq("/lazy <typo> no longer deactivates when the default is off", r.flag, "ultra");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy UTRA" }, { flag: "ultra", config: null });
  eq("/lazy <TYPO> is echoed lowercased", r.stdout, 'LAZY: unknown level "utra" — use lite|full|ultra|off.');
});

for (const other of ["/lazy-help", "/lazy-audit", "/lazy-clean", "/lazy-quality-review", "/lazy-mutation", "/layz-test", "/lazyfoo bar"]) {
  queueTask(async () => {
    const r = await trackIsolated({ prompt: other }, { flag: "ultra" });
    eq(`${other} is left to its own skill`, [r.status, r.stdout, r.flag], [0, "", "ultra"]);
  });
}

queueTask(async () => {
  const box = uniqueHome("tracker-envelope");
  let r = await trackIn(box, { prompt: "<command-name>/lazy</command-name>\n<command-args>ultra</command-args>" }, { flag: null });
  eq("command envelope switches mode", [r.flag, r.stdout], ["ultra", "LAZY MODE CHANGED — level: ultra"]);
  r = await trackIn(box, { prompt: "<command-message>lazy</command-message>\n<command-name>lazy</command-name>\n<command-args>lite</command-args>" });
  eq("command envelope with a leading message still switches", r.flag, "lite");
  r = await trackIn(box, { prompt: "<command-name>lazy</command-name>" });
  eq("command envelope with no args reports only", [r.flag, r.stdout], ["lite", "LAZY MODE ACTIVE — level: lite"]);
  r = await trackIn(box, { prompt: "please explain <command-name>/lazy</command-name><command-args>off</command-args> to me" });
  eq("mid-message envelope stays inert", [r.flag, r.stdout], ["lite", ""]);
  r = await trackIn(box, { prompt: "<command-name>/commit</command-name><command-args>x</command-args>" });
  eq("another skill's envelope is ignored", [r.flag, r.stdout], ["lite", ""]);
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "stop lazy" }, { flag: "ultra" });
  eq("stop lazy deactivates", [r.flag, r.stdout], [null, "LAZY MODE OFF"]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "STOP LAZY." }, { flag: "ultra" });
  eq("STOP LAZY. deactivates", [r.flag, r.stdout], [null, "LAZY MODE OFF"]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "normal mode" }, { flag: "ultra" });
  eq("normal mode deactivates", r.flag, null);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "add a normal mode toggle" }, { flag: "ultra" });
  eq("a prompt merely containing the phrase does NOT deactivate", [r.flag, r.stdout], ["ultra", ""]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "fix the parser bug" }, { flag: "ultra" });
  eq("an ordinary prompt is inert", [r.flag, r.stdout], ["ultra", ""]);
});

for (const [name, payload] of [
  ["empty stdin", ""],
  ["malformed JSON", '{"prompt":'],
  ["missing prompt field", '{"session_id":"x"}'],
  ["null prompt", '{"prompt":null}'],
  ["non-string prompt", '{"prompt":{"a":1}}'],
  ["bare array payload", "[]"],
]) {
  queueTask(async () => {
    const res = await trackIsolated(payload, { flag: "ultra" });
    eq(`${name} exits 0 silently and preserves the flag`, [res.status, res.stdout, res.flag], [0, "", "ultra"]);
  });
}
queueTask(async () => {
  const r = await trackIsolated("\uFEFF" + JSON.stringify({ prompt: "/lazy lite" }), { flag: "ultra" });
  eq("BOM-prefixed payload still parses", r.flag, "lite");
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default ultra" }, { flag: "lite", config: null });
  eq("/lazy default ultra writes config", [r.config, r.stdout], [{ defaultMode: "ultra" }, "LAZY DEFAULT SET — new sessions start in ultra."]);
  eq("/lazy default does not change the session mode", r.flag, "lite");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy full" }, { flag: "lite", config: null });
  eq("a plain switch does not write config", r.config, null);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default review" }, { flag: "lite", config: null });
  eq("/lazy default review is rejected, with a reason",
    [r.config, r.flag, r.stdout], [null, "lite", 'LAZY: "review" is not one of off|lite|full|ultra.']);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default zzz" }, { config: null });
  eq("/lazy default <garbage> says why", r.stdout, 'LAZY: "zzz" is not one of off|lite|full|ultra.');
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default" }, { config: null });
  eq("bare /lazy default asks for a level", r.stdout, "LAZY: a default level is required — one of off|lite|full|ultra.");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default off" }, { config: null });
  eq("/lazy default off is accepted", r.config, { defaultMode: "off" });
});

const blocked = path.join(SANDBOX, "blocked-config");
fs.writeFileSync(blocked, "");
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default ultra" }, { flag: "ultra", env: { XDG_CONFIG_HOME: blocked } });
  ok("a failing writeDefaultMode reports the error",
    r.status === 0 && /^LAZY: could not write the default \(E[A-Z]+[:)]/u.test(r.stdout), r.stdout);
  eq("a failing writeDefaultMode leaves the session mode alone", r.flag, "ultra");
});

const qoder = { QODER_SESSION_ID: "q" };
queueTask(async () => {
  const r = await trackIsolated({ prompt: "hello" }, { flag: null, config: null, env: qoder });
  eq("qoder activates the default on the first prompt", r.flag, "full");
  ok("qoder injects the ruleset as hookSpecificOutput",
    JSON.parse(r.stdout).hookSpecificOutput.additionalContext.startsWith("LAZY MODE ACTIVE — level: full"));
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: null, config: null, env: qoder });
  const bare = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  ok("qoder reports the level a bare /lazy just initialized",
    bare.startsWith("LAZY MODE ACTIVE — level: full") && !bare.includes("LAZY MODE OFF"), bare.slice(0, 120));
  eq("a bare /lazy on qoder still initializes the flag", r.flag, "full");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy" }, { flag: null, config: null, env: { ...qoder, LAZY_DEFAULT_MODE: "off" } });
  eq("a bare /lazy with an off default reports and pins off",
    [r.flag, JSON.parse(r.stdout).hookSpecificOutput.additionalContext],
    ["off", "LAZY MODE OFF — start with /lazy lite|full|ultra."]);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default ultra" }, { flag: null, config: JSON.stringify({ defaultMode: "off" }), env: qoder });
  eq("/lazy default on qoder records the new default", r.config, { defaultMode: "ultra" });
  eq("/lazy default on qoder does not activate it in this session", r.flag, "off");
  eq("/lazy default on qoder says only that new sessions are affected",
    JSON.parse(r.stdout).hookSpecificOutput.additionalContext,
    "LAZY DEFAULT SET — new sessions start in ultra.");
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default off" }, { flag: null, config: JSON.stringify({ defaultMode: "lite" }), env: qoder });
  eq("/lazy default off on qoder leaves this session at the level it had", r.flag, "lite");
  ok("/lazy default off on qoder still injects the live ruleset",
    parses(r.stdout) &&
    JSON.parse(r.stdout).hookSpecificOutput.additionalContext
      .startsWith("LAZY DEFAULT SET — new sessions start in off."),
    r.stdout.slice(0, 160));
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default ultra" },
    { config: null, env: { LAZY_DEFAULT_MODE: "lite" } });
  eq("/lazy default still records the request when the env shadows it", r.config, { defaultMode: "ultra" });
  ok("/lazy default reports the env override instead of claiming success",
    /LAZY_DEFAULT_MODE=lite overrides it/.test(r.stdout) && !/LAZY DEFAULT SET/.test(r.stdout), r.stdout);
});
queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy default ultra" }, { config: null, env: { LAZY_DEFAULT_MODE: "ultra" } });
  ok("an env override that agrees is not reported as a conflict",
    /LAZY DEFAULT SET/.test(r.stdout), r.stdout);
});

queueTask(async () => {
  const box = freshHome("qoder-longlived");
  const stale = path.join(box.home, ".qoder", ".lazy-active-longlived");
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, "ultra");
  const monthAgo = Date.now() / 1000 - 30 * 24 * 60 * 60;
  fs.utimesSync(stale, monthAgo, monthAgo);
  await runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt: "/lazy lite" }),
    { ...box.env, QODER_SESSION_ID: "other" });
  ok("another session's write leaves long-lived session state alone",
    fs.existsSync(stale) && fs.readFileSync(stale, "utf8") === "ultra",
    fs.existsSync(stale) ? fs.readFileSync(stale, "utf8") : "<deleted>");
});

queueTask(async () => {
  const box = freshHome("qoder-session-scope");
  const cfg = path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json");
  fs.mkdirSync(path.dirname(cfg), { recursive: true });
  fs.writeFileSync(cfg, JSON.stringify({ defaultMode: "off" }));
  const inSession = (id, prompt) => runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt }),
    { ...box.env, QODER_SESSION_ID: id });
  const stateOf = (id) => {
    const file = path.join(box.home, ".qoder", qoderStateFile(id));
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };
  await inSession("sessionA", "/lazy default ultra");
  eq("the pin is scoped to the session that ran the command", stateOf("sessionA"), "off");
  const later = await inSession("sessionB", "hello");
  ok("a later qoder session adopts the new default",
    /LAZY MODE ACTIVE — level: ultra/.test(later.stdout), later.stdout.slice(0, 160));
  eq("the later session pins its own state", stateOf("sessionB"), "ultra");
});

for (const mode of ["off", "ultra"]) {
  queueTask(async () => {
    const box = freshHome(`qoder-legacy-${mode}`);
    const sessionId = `legacy-${mode}`;
    const state = path.join(box.home, ".qoder", qoderStateFile(sessionId));
    fs.mkdirSync(path.dirname(state), { recursive: true });
    fs.writeFileSync(state, mode);
    const result = await runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt: "hello" }), {
      ...box.env,
      QODER_SESSION_ID: sessionId,
    });
    const context = parses(result.stdout)
      ? JSON.parse(result.stdout).hookSpecificOutput?.additionalContext || ""
      : result.stdout;
    ok(`Qoder reads a legacy UTF-8 state file for ${mode}`,
      mode === "off" ? result.status === 0 && context === "" : /level: ultra/.test(context),
      `${result.status}: ${context}`);
  });
}

queueTask(async () => {
  const qoderBlocked = freshHome("qoder-blocked-pin");
  fs.writeFileSync(path.join(qoderBlocked.home, ".qoder"), "");
  const r = await trackIn(qoderBlocked, { prompt: "/lazy default ultra" },
    { flag: undefined, config: JSON.stringify({ defaultMode: "lite" }), env: { ...qoder, HOME: qoderBlocked.home } });
  ok("a failed qoder pin reports the failure",
    /could not pin the current level/.test(JSON.parse(r.stdout).hookSpecificOutput.additionalContext),
    r.stdout.slice(0, 200));
  ok("a failed qoder pin does not claim the default was set",
    !/LAZY DEFAULT SET/.test(JSON.parse(r.stdout).hookSpecificOutput.additionalContext),
    r.stdout.slice(0, 200));
  eq("a failed qoder pin leaves the stored default alone", r.config, { defaultMode: "lite" });
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "fix the parser" }, { flag: "off", config: JSON.stringify({ defaultMode: "ultra" }), env: qoder });
  eq("a pinned off survives later prompts on qoder", [r.flag, r.stdout], ["off", ""]);
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "/lazy ultra" }, { flag: "off", config: JSON.stringify({ defaultMode: "ultra" }), env: qoder });
  ok("qoder folds the switch confirmation into one JSON write",
    parses(r.stdout) &&
    JSON.parse(r.stdout).hookSpecificOutput.additionalContext
      .startsWith("LAZY MODE CHANGED — level: ultra\n\nLAZY MODE ACTIVE — level: ultra"));
});

queueTask(async () => {
  const box = uniqueHome("tracker-review");
  const before = await trackIn(box, { prompt: "/lazy ultra" }, { flag: null });
  eq("the live level before /lazy-review", before.flag, "ultra");
  const review = await trackIn(box, { prompt: "/lazy-review" }, { flag: before.flag });
  eq("/lazy-review leaves the live level alone", review.flag, "ultra");
  eq("/lazy-review still emits the review pointer for this turn",
    review.stdout, "LAZY MODE ACTIVE — level: review. Behavior defined by /lazy-review skill.");
  const after = await trackIn(box, { prompt: "/lazy" }, { flag: review.flag });
  eq("a bare /lazy after /lazy-review reports the real level, not review",
    after.stdout, "LAZY MODE ACTIVE — level: ultra");
});

queueTask(async () => {
  const box = freshHome("qoder-off-unwritable");
  const state = path.join(box.home, ".qoder", qoderStateFile("s-unwritable"));
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(path.join(box.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
  fs.writeFileSync(path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "full" }));
  const res = await runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt: "/lazy off" }),
    { ...box.env, QODER_SESSION_ID: "s-unwritable" });
  const context = parses(res.stdout) ? JSON.parse(res.stdout).hookSpecificOutput.additionalContext : "";
  ok("a failed deactivation reports the failure", /could not turn lazy off/.test(context), context.slice(0, 160));
  ok("a failed deactivation does not claim LAZY MODE OFF", !/^LAZY MODE OFF/.test(context), context.slice(0, 160));
  ok("a failed deactivation admits lazy is still active", /still active/.test(context), context.slice(0, 160));
});

queueTask(async () => {
  const box = freshHome("qoder-switch-unwritable");
  const state = path.join(box.home, ".qoder", qoderStateFile("s-unwritable-switch"));
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(path.join(box.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
  fs.writeFileSync(path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "full" }));
  const res = await runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt: "/lazy ultra" }),
    { ...box.env, QODER_SESSION_ID: "s-unwritable-switch" });
  const context = parses(res.stdout) ? JSON.parse(res.stdout).hookSpecificOutput.additionalContext : "";
  ok("a failed switch reports the failure", /could not switch to ultra/.test(context), context.slice(0, 160));
  ok("a failed switch does not claim LAZY MODE CHANGED", !/LAZY MODE CHANGED/.test(context), context.slice(0, 160));
  ok("a failed switch admits the previous level is still active", /still active/.test(context), context.slice(0, 160));
});

queueTask(async () => {
  const r = await trackIsolated({ prompt: "stop lazy" }, { flag: "ultra", env: qoder });
  eq("qoder emits no ruleset after deactivation", [r.flag, JSON.parse(r.stdout)],
    ["off", { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "LAZY MODE OFF" } }]);
});

queueTask(async () => {
  const home = uniqueHome("tracker-qoder-off-flow");
  const opts = { flag: null, config: JSON.stringify({ defaultMode: "full" }), env: qoder };
  let step = await trackIn(home, { prompt: "/lazy off" }, opts);
  eq("qoder /lazy off records an explicit off", step.flag, "off");
  step = await trackIn(home, { prompt: "fix the parser" }, { ...opts, flag: step.flag });
  eq("qoder stays off on the next ordinary prompt", [step.flag, step.stdout], ["off", ""]);
  step = await trackIn(home, { prompt: "/lazy default ultra" }, { ...opts, flag: step.flag });
  ok("qoder /lazy default does not re-enable an off session",
    step.flag === "off" && !/# Lazy/.test(step.stdout), JSON.stringify([step.flag, step.stdout.slice(0, 120)]));
  step = await trackIn(home, { prompt: "fix the parser" }, { ...opts, flag: step.flag, config: JSON.stringify({ defaultMode: "ultra" }) });
  eq("qoder stays off after the default moved", [step.flag, step.stdout], ["off", ""]);
  step = await trackIn(home, { prompt: "/lazy full" }, { ...opts, flag: step.flag });
  eq("qoder can be switched back on after an explicit off", step.flag, "full");
});

for (const [name, prompt] of [
  ["report-only /lazy", "/lazy"],
  ["/lazy <typo>", "/lazy utra"],
  ["/lazy default ultra", "/lazy default ultra"],
  ["/lazy default review", "/lazy default review"],
]) {
  queueTask(async () => {
    const res = await trackIsolated({ prompt }, { flag: "ultra", config: null, env: qoder });
    ok(`qoder emits one JSON object for ${name}`, parses(res.stdout), res.stdout.slice(0, 120));
  });
}

const subagentBoxes = new Map();
for (const [key, flag] of [
  ["none", null],
  ["off", "off"],
  ["banana", "banana"],
  ["ultra", "ultra"],
  ["review", "review"],
  ["padded", "  ULTRA  "],
]) {
  const box = freshHome(`subagent-${key}`);
  if (flag !== null) fs.writeFileSync(box.flag, flag);
  subagentBoxes.set(key, box);
}
function subagentAsync(payload, { flagKey = "ultra", matcher } = {}) {
  const env = { ...subagentBoxes.get(flagKey).env };
  if (matcher !== undefined) env.LAZY_SUBAGENT_MATCHER = matcher;
  return runHookAsync("lazy-subagent.js", payload, env);
}
const injected = (res) => res.stdout.length > 0 && JSON.parse(res.stdout).hookSpecificOutput.hookEventName === "SubagentStart";

queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "none" });
  eq("no flag: inject nothing", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "off" });
  eq("flag=off: inject nothing", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "banana" });
  eq("an invalid flag reads as off, so nothing is injected", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "ultra" });
  ok("no matcher: inject into a general-purpose subagent", injected(s));
  ok("subagent payload is the compact shared ruleset",
    JSON.parse(s.stdout).hookSpecificOutput.additionalContext.includes("## Intensity"));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"Explore"}');
  eq("no matcher: skip the read-only Explore agents", [s.status, s.stdout], [0, ""]);
});
for (const agentType of ["Plan", "explorer", "claude-code-guide"]) {
  queueTask(async () => {
    const s = await subagentAsync(JSON.stringify({ agent_type: agentType }));
    ok(`no matcher: inject into ${agentType}`, injected(s));
  });
}
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"Explore"}', { matcher: "." });
  ok("a matcher of . injects into Explore too", injected(s));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"Explore"}', { matcher: "" });
  eq("an empty matcher keeps the default", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"Explore"}', { matcher: "[unclosed" });
  eq("an invalid matcher keeps the default", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "review" });
  eq("flag=review injects the pointer",
    JSON.parse(s.stdout).hookSpecificOutput.additionalContext,
    "LAZY MODE ACTIVE — level: review. Behavior defined by /lazy-review skill.");
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { flagKey: "padded" });
  ok("a padded/uppercased flag is normalized before use",
    JSON.parse(s.stdout).hookSpecificOutput.additionalContext.includes("## Intensity"));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { matcher: "general" });
  ok("matcher: unanchored substring matches", injected(s));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { matcher: "GENERAL" });
  ok("matcher is case-insensitive", injected(s));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { matcher: "^general-purpose$" });
  ok("matcher: anchored exact match", injected(s));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"explore"}', { matcher: "explore|general" });
  ok("matcher: alternation", injected(s));
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { matcher: "^explore$" });
  eq("matcher: definite mismatch skips injection", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"Explore"}', { matcher: "^(?!explore$)" });
  eq("the documented Explore exclusion skips Explore", [s.status, s.stdout], [0, ""]);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"general-purpose"}', { matcher: "^(?!explore$)" });
  ok("the documented Explore exclusion still injects other agents", injected(s));
});
for (const [name, payload] of [
  ["missing agent_type", '{}'],
  ["empty agent_type", '{"agent_type":""}'],
  ["malformed JSON", "{oops"],
  ["empty stdin", ""],
]) {
  queueTask(async () => {
    const s = await subagentAsync(payload, { matcher: "^explore$" });
    ok(`matcher fails open on ${name}`, injected(s));
  });
}
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"anything"}', { matcher: "[unclosed" });
  ok("an invalid matcher regex is treated as unset (and never crashes)", injected(s) && s.status === 0);
});
queueTask(async () => {
  const s = await subagentAsync('{"agent_type":"zzz"}', { matcher: "" });
  ok("an empty matcher means no matcher", injected(s));
});

const files = path.join(SANDBOX, "files");
fs.mkdirSync(files, { recursive: true });
const TS_SLOP = 'export function f(v: any) { return v as unknown as string; }\nconst n: string = "claude";\n';
const JS_SLOP = 'vi.mock("./db");\nconst x = Reflect.get(o, k);\n';
const write = (name, body) => { const p = path.join(files, name); fs.writeFileSync(p, body); return p; };
const dirtyTs = write("dirty.ts", TS_SLOP);
const cleanTs = write("clean.ts", "export const add = (a: number, b: number): number => a + b;\n");
const bigTs = write("many.ts", "const x: any = 1;\n".repeat(3000));

function editCheckAsync(payload) {
  return runHookAsync("edit-check.js", typeof payload === "string" ? payload : JSON.stringify(payload));
}
const toolPayload = (file, extra = {}) => ({ tool_name: "Write", tool_input: { file_path: file, ...extra } });
const contextOf = (res) => JSON.parse(res.stdout).hookSpecificOutput.additionalContext;

queueTask(async () => {
  const e = await editCheckAsync(toolPayload(dirtyTs));
  eq("edit-check exits 0 on findings", e.status, 0);
  const parsed = e.stdout ? JSON.parse(e.stdout) : null;
  ok("edit-check emits PostToolUse hookSpecificOutput", parsed && parsed.hookSpecificOutput.hookEventName === "PostToolUse");
  ok("edit-check surfaces findings as additionalContext",
    parsed && parsed.hookSpecificOutput.additionalContext.startsWith("slop-check findings for the file you just wrote"));
  ok("edit-check never blocks (no decision/permission field)",
    parsed && !("decision" in parsed) && !("permissionDecision" in parsed.hookSpecificOutput));
});

const silentEditPayloads = [
  ["clean file", toolPayload(cleanTs)],
  ["unknown extension", toolPayload(write("notes.md", "# hi\n"))],
  ["no extension", toolPayload(path.join(files, "Makefile"))],
  ["a .d.ts declaration file", toolPayload(write("types.d.ts", TS_SLOP))],
  ["missing file_path", { tool_input: {} }],
  ["missing tool_input", { tool_name: "Edit" }],
  ["null file_path", { tool_input: { file_path: null } }],
  ["malformed JSON", "{oops"],
  ["empty stdin", ""],
];
for (const [name, payload] of silentEditPayloads) {
  queueTask(async () => {
    const res = await editCheckAsync(payload);
    eq(`edit-check stays silent + exit 0 on ${name}`, [res.status, res.stdout], [0, ""]);
  });
}

const generatedTs = write("generated.ts", TS_SLOP.padEnd(1_000_001));
queueTask(async () => {
  const oversizedEdit = await editCheckAsync(toolPayload(generatedTs));
  eq("an oversized edit remains advisory", oversizedEdit.status, 0);
  ok("a size-limited edit reports why it was not verified",
    /skipped 1 file over 1000000 bytes/u.test(oversizedEdit.stdout));
});

queueTask(async () => {
  const missingEdit = await editCheckAsync(toolPayload(path.join(files, "missing.ts")));
  eq("an unreadable file still exits 0", missingEdit.status, 0);
  ok("an unreadable file reports failed verification", contextOf(missingEdit).includes("check failed"));
});

for (const ext of ["ts", "tsx", "mts", "cts"]) {
  const file = ext === "ts" ? dirtyTs : write(`dirty.${ext}`, TS_SLOP);
  queueTask(async () => {
    const res = await editCheckAsync(toolPayload(file));
    ok(`edit-check applies TypeScript rules to .${ext}`, res.status === 0 && res.stdout.includes("no-any"));
  });
}
for (const ext of ["js", "jsx", "mjs", "cjs"]) {
  const file = write(`slop.${ext}`, JS_SLOP);
  queueTask(async () => {
    const res = await editCheckAsync(toolPayload(file));
    ok(`edit-check checks .${ext}`, res.status === 0 && res.stdout.includes("no-reflect"));
  });
}

const assertionTs = write("assertion.ts", "const user = payload as User;\n");
queueTask(async () => {
  const assertionEdit = contextOf(await editCheckAsync(toolPayload(assertionTs)));
  ok("edit-check labels assertion findings like the CLI", assertionEdit.includes("assertion.ts:1:22 type assertion review"), assertionEdit);
  ok("edit-check hides the legacy assertion rule id", !assertionEdit.includes("require-safety-comment"), assertionEdit);
});

const upperTs = write("PROBE.TS", JS_SLOP + TS_SLOP);
queueTask(async () => {
  const e = await editCheckAsync(toolPayload(upperTs));
  ok("an uppercase .TS file is scanned at all", e.status === 0 && e.stdout.includes("no-reflect"));
  ok("an uppercase .TS file gets the TypeScript rules", e.stdout.includes("no-any"));
});

for (const [name, source, changed, rule] of [
  ["accumulator.js", "const result = [1, 2].reduce((acc, value) => {\n\n\n\n\n  return acc.concat(value);\n}, []);\n", "  return acc.concat(value);", "no-reduce-accumulator-copy"],
  ["pipeline.js", "const result = [1, 2]\n  .filter(value => value > 0)\n\n\n\n\n  .map(value => value * 2);\n", "  .map(value => value * 2);", "no-array-filter-map"],
]) {
  const file = write(name, source);
  queueTask(async () => {
    const result = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: file, old_string: "", new_string: changed } });
    eq(`array check stays advisory for ${name}`, result.status, 0);
    ok(`an Edit reports the changed multiline operation in ${name}`, result.stdout.includes(rule), result.stdout);
    const output = result.stdout ? JSON.parse(result.stdout) : null;
    ok(`array findings never block ${name}`, output && output.decision === undefined && output.hookSpecificOutput.permissionDecision === undefined);
  });
}

const receiverSpan = [
  "const customCollection = getCollection();",
  "const result = customCollection",
  "",
  "",
  "",
  "",
  "",
  "  .filter(value => value > 0)",
  "  .map(value => value * 2);",
  "const preexisting = Reflect.get(source, key);",
  "",
].join("\n");
const reducerInitialSpan = [
  "const customCollection = getCollection();",
  "const items = [1, 2];",
  "const result = items.reduce(",
  "  (acc, item) => {",
  "    return acc.concat(item);",
  "  },",
  "",
  "",
  "",
  "",
  "",
  "  customCollection,",
  ");",
  "const preexisting = Reflect.get(source, key);",
  "",
].join("\n");
for (const [name, source, oldString, newString, rule] of [
  ["receiver-only filter/map", receiverSpan, "const result = customCollection", "const result = []", "no-array-filter-map"],
  ["initial-only reducer", reducerInitialSpan, "  customCollection,", "  [],", "no-reduce-accumulator-copy"],
]) {
  const file = write(`span-${name.split(" ")[0]}.js`, source.replace(oldString, newString));
  const payloads = [
    ["Write", { tool_name: "Write", tool_input: { file_path: file } }],
    ["Edit", { tool_name: "Edit", tool_input: { file_path: file, old_string: oldString, new_string: newString } }],
    ["MultiEdit", { tool_name: "MultiEdit", tool_input: { file_path: file, edits: [{ old_string: oldString, new_string: newString }] } }],
  ];
  for (const [tool, payload] of payloads) {
    queueTask(async () => {
      const result = await editCheckAsync(payload);
      ok(`${tool} reports a ${name} beyond hook padding`, result.status === 0 && result.stdout.includes(rule), result.stdout);
    });
  }
}

const hookSuppressedPipeline = write("suppressed-pipeline.js", [
  "const users = [];",
  "// slop-check-ignore no-array-filter-map -- preserve callback order",
  "const changed = users",
  "  .filter(active)",
  "  .map(normalize);",
  "",
  "",
  "",
  "const next = users",
  "  .filter(active)",
  "  .map(email);",
  "",
].join("\n"));
for (const [tool, payload] of [
  ["Write", { tool_name: "Write", tool_input: { file_path: hookSuppressedPipeline } }],
  ["Edit", { tool_name: "Edit", tool_input: { file_path: hookSuppressedPipeline, old_string: ".map(email)", new_string: ".map(normalize)" } }],
  ["MultiEdit", { tool_name: "MultiEdit", tool_input: { file_path: hookSuppressedPipeline, edits: [{ old_string: ".map(email)", new_string: ".map(normalize)" }] } }],
]) {
  queueTask(async () => {
    const result = await editCheckAsync(payload);
    if (tool === "Write") {
      const context = contextOf(result);
      ok("a Write keeps an unrelated later pipeline finding", context.includes("suppressed-pipeline.js:10:3 no-array-filter-map"), context);
      ok("a Write does not report the receiver-suppressed pipeline", !context.includes("suppressed-pipeline.js:4:3 no-array-filter-map"), context);
    } else {
      eq(`a ${tool} suppresses the changed receiver-spanning pipeline`, [result.status, result.stdout], [0, ""]);
    }
  });
}

const ranges = write("ranges.ts", "const ok = 1;\nconst bad: any = 2;\nconst also: any = 3;\nconst more: any = 4;\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: ranges, old_string: "x", new_string: "const bad: any = 2;" } });
  const scoped = contextOf(e);
  ok("an Edit reports the findings it wrote", scoped.includes("ranges.ts:2"));
  ok("an Edit does not report findings far from the edit", !scoped.includes("ranges.ts:4"));
  ok("an Edit counts the rest of the file without claiming it predates the edit",
    /further findings? elsewhere in this file, not attributed to this edit/.test(scoped) &&
    !/predate|leave them alone/.test(scoped), scoped);
});

{
  const lines = Array.from({ length: 45 }, (_, i) => `const ok${i + 1} = ${i + 1};`);
  for (const line of [2, 20, 40]) lines[line - 1] = "const bad: any = 2;";
  for (const line of [10, 30, 43]) lines[line - 1] = "const other: any = 1;";
  const replaced = write("replaced.ts", lines.join("\n") + "\n");
  queueTask(async () => {
    const out = contextOf(await editCheckAsync({ tool_name: "Edit",
      tool_input: { file_path: replaced, old_string: "x", new_string: "const bad: any = 2;", replace_all: true } }));
    ok("replace_all reports every occurrence it wrote",
      ["replaced.ts:2:", "replaced.ts:20:", "replaced.ts:40:"].every((at) => out.includes(at)), out);
    ok("replace_all does not report lines between occurrences",
      ["replaced.ts:10:", "replaced.ts:30:", "replaced.ts:43:"].every((at) => !out.includes(at)), out);
  });
}

{
  const lines = Array.from({ length: 29 }, (_, i) => `const value${i + 1} = ${i + 1};`);
  lines[11] = "const boundary: any = 1;";
  lines[15] = "const outside: any = 1;";
  lines[16] = "function load() {";
  lines[17] = "  try { work();";
  lines[18] = "  } catch (error) {";
  lines.fill("", 19, 27);
  lines[27] = "  return null;";
  lines[28] = "  }\n}";
  const file = write("nested-edits.ts", lines.join("\n"));
  const edits = [lines[27], lines.slice(3, 11).join("\n"), lines[6]].map(
    new_string => ({ old_string: "previous", new_string }),
  );
  queueTask(async () => {
    const out = contextOf(await editCheckAsync({ tool_name: "MultiEdit", tool_input: { file_path: file, edits } }));
    ok("a nested edit preserves the outer range's inclusive endpoint", out.includes("nested-edits.ts:12:"), out);
    ok("disjoint edits do not report the gap between them", !out.includes("nested-edits.ts:16:"), out);
    ok("an out-of-order edit intersects a finding anchored before its range",
      out.includes("nested-edits.ts:19:") && out.includes("no-catch-fake-success"), out);
  });
}

for (const input of [
  { old_string: "removed", new_string: "" },
  { old_string: "removed", new_string: "not in file" },
]) {
  queueTask(async () => {
    const context = contextOf(await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: ranges, ...input } }));
    ok("unknown edit scope labels file-wide findings without attribution",
      context.includes("edit scope unknown; not attributed to this edit") && !context.includes("lines you just wrote"), context);
  });
}

{
  const content = ["const bad: any = 2;", ...Array(30).fill(""), "const bad: any = 2;"].join("\n");
  const file = write("preexisting-replacement.ts", content);
  queueTask(async () => {
    const context = contextOf(await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: file,
      old_string: "const old = 1;", new_string: "const bad: any = 2;", replace_all: true } }));
    ok("replace-all does not claim matching pre-existing text was just written",
      context.includes("not proof these findings were introduced by this edit") && !context.includes("lines you just wrote"), context);
  });
}

const blockTs = write("block.ts",
  "export function run() {\n  try {\n    work();\n  } catch (e) {\n    console.log(e);\n    throw e;\n  }\n}\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: blockTs, old_string: "x", new_string: "    throw e;" } });
  ok("an Edit inside a catch block reports the block finding it created",
    e.stdout.includes("block.ts:4") && e.stdout.includes("no-log-and-rethrow"), e.stdout);
});

const spacedTs = write("spaced.ts",
  "export function run() {\n  try {\n    work();\n  } catch (e) {\n\n\n\n\n    return null;\n  }\n}\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: spacedTs, old_string: "x", new_string: "    return null;" } });
  ok("an Edit deep inside a catch block still reports the block finding it created",
    e.stdout.includes("spaced.ts:4") && e.stdout.includes("no-catch-fake-success"), e.stdout);
});

const jsdocTs = write("jsdoc.ts",
  "/**\n * Combine two numbers.\n * @param {number} a first\n */\nexport function add(a: number, b: number): number {\n  return a + b;\n}\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: jsdocTs, old_string: "x", new_string: " * @param {number} a first" } });
  ok("an Edit inside a multi-line comment still reports the comment finding",
    e.stdout.includes("jsdoc.ts:1") && e.stdout.includes("no-typed-jsdoc"), e.stdout);
});

const trailingTs = write("trailing.ts", "const ok = 1;\nconst mid = 2;\nconst bad: any = 3;\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: trailingTs, old_string: "x", new_string: "const ok = 1;\n" } });
  eq("a trailing newline does not stretch the edit onto the next lines", e.stdout, "");
});
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: ranges, old_string: "x", new_string: "NOT IN THE FILE" } });
  ok("an unlocatable edit falls back to the whole file",
    contextOf(e).includes("ranges.ts:2") && contextOf(e).includes("ranges.ts:4"));
});
queueTask(async () => {
  const e = await editCheckAsync(toolPayload(ranges));
  ok("a Write reports the whole file",
    contextOf(e).includes("ranges.ts:2") && contextOf(e).includes("ranges.ts:4"));
});

queueTask(async () => {
  const e = await editCheckAsync(toolPayload(bigTs));
  ok("a findings-heavy file produces one complete JSON object on a normal EOF",
    e.status === 0 && parses(e.stdout));
  ok("a findings-heavy file has its finding list capped",
    contextOf(e).length < 20000, String(contextOf(e).length));
  ok("the cap says how many findings it dropped",
    /\(\d+ more on these lines, not listed\.\)/.test(contextOf(e)), contextOf(e).slice(-200));
  eq("a repeated message is stated once", contextOf(e).split("`any` disables the type system").length - 1, 1);
  ok("findings name the edited file without repeating its full path",
    contextOf(e).includes("  many.ts:2:") && !contextOf(e).includes(bigTs), contextOf(e).slice(0, 300));
});

const typeFindings = Array.from({ length: 50 }, (_, i) => `const value${i}: any = ${i};`);
const mixedRules = write("mixed-rules.ts", [...typeFindings, "const copy = JSON.parse(JSON.stringify(value0));"].join("\n"));
queueTask(async () => {
  const e = await editCheckAsync(toolPayload(mixedRules));
  const mixedContext = contextOf(e);
  ok("a capped report keeps a location for a less frequent rule",
    mixedContext.includes("mixed-rules.ts:51:") && mixedContext.includes("no-json-clone"), mixedContext);
  eq("a capped report keeps its location budget", mixedContext.split("  mixed-rules.ts:").length - 1, 40);
  ok("omitted duplicates are counted", mixedContext.includes("(11 more on these lines, not listed.)"), mixedContext);
});

const namesTs = write("names.ts", "const enhancedFetch = wrap(fetch);\nconst enhancedLoad = wrap(load);\n");
queueTask(async () => {
  const e = await editCheckAsync(toolPayload(namesTs));
  ok("a rule's different messages are each kept",
    contextOf(e).includes('"enhancedFetch" is named') && contextOf(e).includes('"enhancedLoad" is named'), contextOf(e));
});

const ocBox = freshHome("opencode");
const blockedConfigDir = path.join(SANDBOX, "blocked-opencode");
fs.writeFileSync(blockedConfigDir, "");
async function opencodeCommand(commandArguments, configHome = blockedConfigDir) {
  const source = `
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, ".opencode", "plugins", "lazy.mjs")).href)};
    const logs = [];
    const hooks = await plugin({ client: { app: { log: async ({ body }) => { logs.push(body); } } } });
    await hooks["command.execute.before"]({ command: "lazy", arguments: ${JSON.stringify(commandArguments)} });
    process.stdout.write(JSON.stringify(logs));
  `;
  const res = await spawnAsync(process.execPath, ["--input-type=module", "-e", source], {
    env: baseEnv({ ...ocBox.env, XDG_CONFIG_HOME: configHome }),
    timeout: 20000,
  });
  return { status: res.status, logs: res.stdout ? JSON.parse(res.stdout) : null, stderr: res.stderr || "" };
}
for (const [name, args] of [["a mode switch", "ultra"], ["/lazy default", "default ultra"]]) {
  queueTask(async () => {
    const res = await opencodeCommand(args);
    ok(`opencode survives an unwritable config on ${name}`, res.status === 0, res.stderr.slice(0, 200));
    ok(`opencode logs the failed write on ${name}`,
      Array.isArray(res.logs) && res.logs.some((l) => l.level === "error" && /could not/.test(l.message)),
      JSON.stringify(res.logs));
  });
}

queueTask(async () => {
  const ocLive = freshHome("opencode-live");
  const ocState = path.join(ocLive.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.mkdirSync(path.dirname(ocState), { recursive: true });
  fs.writeFileSync(ocState, "lite");
  const bareLazy = await opencodeCommand("", ocLive.env.XDG_CONFIG_HOME);
  eq("a bare /lazy reports the live level", bareLazy.logs, [{ service: "lazy", level: "info", message: "lazy lite" }]);
  eq("a bare /lazy leaves the live level alone", fs.readFileSync(ocState, "utf8"), "lite");
});

queueTask(async () => {
  const rejecting = `
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, ".opencode", "plugins", "lazy.mjs")).href)};
    process.on("unhandledRejection", (e) => { process.stdout.write("UNHANDLED:" + e); process.exit(3); });
    const hooks = await plugin({ client: { app: { log: async () => { throw new Error("connection closed"); } } } });
    await hooks["command.execute.before"]({ command: "lazy", arguments: "default ultra" });
    await new Promise((r) => setTimeout(r, 50));
    process.stdout.write("SURVIVED");
  `;
  const res = await spawnAsync(process.execPath, ["--input-type=module", "-e", rejecting],
    { env: baseEnv(freshHome("opencode-log-reject").env), timeout: 20000 });
  ok("a rejecting OpenCode log does not become an unhandled rejection",
    res.status === 0 && res.stdout.includes("SURVIVED"), `${res.status} ${res.stdout.slice(0, 120)}`);
});

for (const [name, body] of [["an empty", ""], ["an invalid", "nonsense"]]) {
  queueTask(async () => {
    const box = freshHome(`opencode-${name.replace(/\W/gu, "")}-state`);
    fs.mkdirSync(path.join(box.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
    fs.writeFileSync(path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "lite" }));
    const state = path.join(box.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
    fs.mkdirSync(path.dirname(state), { recursive: true });
    fs.writeFileSync(state, body);
    const res = await opencodeCommand("default ultra", box.env.XDG_CONFIG_HOME);
    eq(`/lazy default leaves ${name} state file untouched`, fs.readFileSync(state, "utf8"), body);
    ok(`/lazy default reports that ${name} state file follows the new default`,
      Array.isArray(res.logs) && res.logs.some((l) => /follows the new default/.test(l.message)),
      JSON.stringify(res.logs));
  });
}

queueTask(async () => {
  const box = freshHome("opencode-valid-state");
  const state = path.join(box.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.mkdirSync(path.dirname(state), { recursive: true });
  fs.writeFileSync(state, "ultra");
  const res = await opencodeCommand("default lite", box.env.XDG_CONFIG_HOME);
  ok("/lazy default clears a stored level so the default can apply",
    !fs.existsSync(state), fs.existsSync(state) ? fs.readFileSync(state, "utf8") : "");
  ok("/lazy default says which level it cleared",
    Array.isArray(res.logs) && res.logs.some((l) => /cleared the stored ultra level/.test(l.message)),
    JSON.stringify(res.logs));
});

queueTask(async () => {
  const box = freshHome("opencode-default-reachable");
  fs.mkdirSync(path.join(box.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
  fs.writeFileSync(path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "full" }));
  await opencodeCommand("lite", box.env.XDG_CONFIG_HOME);
  await opencodeCommand("default ultra", box.env.XDG_CONFIG_HOME);
  const later = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, ".opencode", "plugins", "lazy.mjs")).href)};
    const hooks = await plugin({ client: { app: { log: async () => {} } } });
    const out = { system: [] };
    await hooks["experimental.chat.system.transform"]({}, out);
    console.log(JSON.stringify(out.system.join("\\n")));
  `], { env: baseEnv(box.env), timeout: 20000 });
  const injectedText = later.status === 0 ? JSON.parse(later.stdout.trim()) : "";
  ok("a later chat reaches the new default after an explicit level was set",
    /level: ultra/.test(injectedText) && !/level: lite/.test(injectedText),
    later.stderr.slice(0, 200) || injectedText.slice(0, 200));
});

queueTask(async () => {
  const ocDefault = freshHome("opencode-default");
  const ocDefaultState = path.join(ocDefault.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.mkdirSync(path.join(ocDefault.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
  fs.writeFileSync(path.join(ocDefault.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "ultra" }));
  const ocDefaultOff = await opencodeCommand("default off", ocDefault.env.XDG_CONFIG_HOME);
  ok("/lazy default off records the new default",
    Array.isArray(ocDefaultOff.logs) && ocDefaultOff.logs.some((l) => l.message.startsWith("lazy default off")),
    JSON.stringify(ocDefaultOff.logs));
  ok("/lazy default writes no global state file to pin the session",
    !fs.existsSync(ocDefaultState),
    fs.existsSync(ocDefaultState) ? fs.readFileSync(ocDefaultState, "utf8") : "<no state file>");
  ok("/lazy default says the chat follows the new default",
    ocDefaultOff.logs.some((l) => /follows the new default/.test(l.message)),
    JSON.stringify(ocDefaultOff.logs));
});

queueTask(async () => {
  const box = freshHome("opencode-later-session");
  fs.mkdirSync(path.join(box.env.XDG_CONFIG_HOME, "lazy"), { recursive: true });
  fs.writeFileSync(path.join(box.env.XDG_CONFIG_HOME, "lazy", "config.json"), JSON.stringify({ defaultMode: "full" }));
  await opencodeCommand("default ultra", box.env.XDG_CONFIG_HOME);
  const later = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, ".opencode", "plugins", "lazy.mjs")).href)};
    const hooks = await plugin({ client: { app: { log: async () => {} } } });
    const out = { system: [] };
    await hooks["experimental.chat.system.transform"]({}, out);
    console.log(JSON.stringify(out.system.join("\\n")));
  `], { env: baseEnv(box.env), timeout: 20000 });
  const injectedText = later.status === 0 ? JSON.parse(later.stdout.trim()) : "";
  ok("a later OpenCode session starts at the newly saved default",
    /level: ultra/.test(injectedText) && !/level: full/.test(injectedText),
    later.stderr.slice(0, 200) || injectedText.slice(0, 200));
});

queueTask(async () => {
  const ocBlockedPin = freshHome("opencode-blocked-config");
  const ocBlockedState = path.join(ocBlockedPin.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.writeFileSync(path.join(ocBlockedPin.env.XDG_CONFIG_HOME, "lazy"), "");
  const ocPinFail = await opencodeCommand("default ultra", ocBlockedPin.env.XDG_CONFIG_HOME);
  ok("a failed default write is reported",
    Array.isArray(ocPinFail.logs) && ocPinFail.logs.some((l) => l.level === "error" && /could not write the default/.test(l.message)),
    JSON.stringify(ocPinFail.logs));
  ok("a failed default write does not report the default as set",
    Array.isArray(ocPinFail.logs) && !ocPinFail.logs.some((l) => /^lazy default /.test(l.message)),
    JSON.stringify(ocPinFail.logs));
  ok("a failed default write leaves no state file behind",
    !fs.existsSync(ocBlockedState),
    fs.existsSync(ocBlockedState) ? fs.readFileSync(ocBlockedState, "utf8") : "<no state file>");
});

queueTask(async () => {
  const ocPinned = freshHome("opencode-pinned");
  const ocPinnedState = path.join(ocPinned.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.mkdirSync(path.dirname(ocPinnedState), { recursive: true });
  fs.writeFileSync(ocPinnedState, "lite");
  const ocHeld = await opencodeCommand("default ultra", ocPinned.env.XDG_CONFIG_HOME);
  ok("/lazy default clears the stored level rather than being shadowed by it",
    !fs.existsSync(ocPinnedState),
    fs.existsSync(ocPinnedState) ? fs.readFileSync(ocPinnedState, "utf8") : "");
  ok("/lazy default names the level it cleared",
    Array.isArray(ocHeld.logs) && ocHeld.logs.some((l) => /cleared the stored lite level/.test(l.message)),
    JSON.stringify(ocHeld.logs));
});

queueTask(async () => {
  const ocKeep = freshHome("opencode-failed-default-keeps-level");
  const ocKeepState = path.join(ocKeep.env.XDG_CONFIG_HOME, "opencode", ".lazy-active");
  fs.mkdirSync(path.dirname(ocKeepState), { recursive: true });
  fs.writeFileSync(ocKeepState, "lite");
  fs.writeFileSync(path.join(ocKeep.env.XDG_CONFIG_HOME, "lazy"), "");
  const ocKeptRes = await opencodeCommand("default ultra", ocKeep.env.XDG_CONFIG_HOME);
  ok("a failed default write reports the failure",
    Array.isArray(ocKeptRes.logs) && ocKeptRes.logs.some((l) => l.level === "error" && /could not write the default/.test(l.message)),
    JSON.stringify(ocKeptRes.logs));
  ok("a failed default write keeps the level the user already had",
    fs.existsSync(ocKeepState) && fs.readFileSync(ocKeepState, "utf8").trim() === "lite",
    fs.existsSync(ocKeepState) ? fs.readFileSync(ocKeepState, "utf8") : "<GONE>");
});

write("-dash.ts", "const value: any = 1;\n");
queueTask(async () => {
  const res = await runHookAsync("edit-check.js",
    JSON.stringify({ tool_name: "Edit", tool_input: { file_path: "-dash.ts", new_string: "const value: any = 1;" } }),
    {}, { cwd: files });
  ok("a dash-leading filename still reports findings through the hook",
    res.stdout.includes("no-any"), res.stdout.slice(0, 200) || "<no output>");
});

queueTask(async () => {
  const probe = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, ".opencode", "plugins", "lazy.mjs")).href)};
    const hooks = await plugin({ client: { app: { log: async () => {} } } });
    const config = {};
    await hooks.config(config);
    console.log(JSON.stringify(config.command));
  `], { env: baseEnv(freshHome("opencode-skills-dir").env), timeout: 20000 });
  const commands = probe.status === 0 ? JSON.parse(probe.stdout.trim()) : {};
  const skillsDir = path.join(ROOT, "skills");
  for (const name of ["lazy-clean", "layz-test", "lazy-quality-review", "lazy-mutation"]) {
    const command = commands[name];
    const skill = path.join(skillsDir, name, "SKILL.md");
    ok(`OpenCode /${name} resolves its installed skill`,
      command?.template.includes(skill) && !command.template.includes("<skills-dir>") && fs.existsSync(skill));
    ok(`OpenCode /${name} preserves arguments for the model`, command?.template.includes("$ARGUMENTS"));
  }
  for (const name of ["lazy", "lazy-review", "lazy-audit"]) {
    const template = commands[name]?.template || "";
    ok(`OpenCode /${name} resolves <skills-dir>`, template && !template.includes("<skills-dir>"), probe.stderr.slice(0, 200));
    const links = template.split(skillsDir).slice(1)
      .map((rest) => rest.match(/^([^)>]*?\.md)>\)/u)?.[1])
      .filter(Boolean)
      .map((rest) => path.join(skillsDir, rest));
    ok(`OpenCode /${name} links the language checks`,
      links.includes(path.join(skillsDir, "lazy", "references", "simplification-checks.md")) &&
      links.includes(path.join(skillsDir, "lazy", "references", "python-checks.md")), links.join(", "));
    for (const link of links) ok(`OpenCode /${name} link ${link} exists`, fs.existsSync(link));
  }
});

// `$&` and `$'` are valid in a directory name but are replacement patterns in
// String#replaceAll; the install path must land in the template verbatim.
{
  const { parseCommandFile } = require(path.join(ROOT, ".opencode", "plugins", "lazy-frontmatter.cjs"));
  // Spaces and `)` are also valid there but end a bare Markdown destination.
  const oddDir = path.join(SANDBOX, "lazy $&clean$'x (copy)", "skills");
  const { template } = parseCommandFile(path.join(ROOT, ".opencode", "command", "lazy-review.md"), oddDir);
  ok("OpenCode inserts a skills path with replacement patterns literally",
    template.includes(`${oddDir}/lazy/references/python-checks.md`) && !template.includes("<skills-dir>"),
    template.slice(template.indexOf("TS/JS checks"), template.indexOf("TS/JS checks") + 160));
  ok("OpenCode wraps link targets so spaces and parentheses stay in the link",
    template.includes(`](<${oddDir}/lazy/references/python-checks.md>)`) &&
    template.includes(`](<${oddDir}/lazy/references/simplification-checks.md>)`),
    template.slice(template.indexOf("TS/JS checks"), template.indexOf("TS/JS checks") + 200));
}

// Link targets must survive every character a valid path can hold. Expected
// values follow CommonMark pointy destinations: `<`/`>` as entities, `&` only
// where it would otherwise decode as one, and a backslash only before
// punctuation (so Windows separators stay readable).
{
  const target = instructions.markdownLinkTarget;
  eq("link target keeps an ordinary path readable", target("/opt/lazy clean (copy)/x.md"), "</opt/lazy clean (copy)/x.md>");
  eq("link target encodes angle brackets", target("/tmp/lazy>copy<x/y.md"), "</tmp/lazy&gt;copy&lt;x/y.md>");
  eq("link target keeps a literal entity-shaped name", target("/tmp/r&amp;d/x.md"), "</tmp/r&amp;amp;d/x.md>");
  eq("link target keeps a bare ampersand", target("/tmp/a$&b/x.md"), "</tmp/a$&b/x.md>");
  eq("link target keeps Windows separators", target("C:\\Users\\me\\x.md"), "<C:\\Users\\me\\x.md>");
  eq("link target escapes a backslash before punctuation", target("C:\\R~1\\(copy)\\x.md"), "<C:\\R~1\\\\(copy)\\x.md>");
  const { parseCommandFile } = require(path.join(ROOT, ".opencode", "plugins", "lazy-frontmatter.cjs"));
  const angled = parseCommandFile(path.join(ROOT, ".opencode", "command", "lazy-review.md"), "/tmp/lazy>copy/skills").template;
  ok("OpenCode encodes angle brackets in resolved link targets",
    angled.includes("](</tmp/lazy&gt;copy/skills/lazy/references/python-checks.md>)"), angled.slice(0, 120));
}

// One drift guard over every command template, not just /lazy: the help card
// carried the same stale claim that an omitted level means full, which sent the
// agent to work at full while the transform injected the persisted level. Both
// patterns are negative, so rewording the report sentence stays free.
{
  const { parseCommandFile } = require(path.join(ROOT, ".opencode", "plugins", "lazy-frontmatter.cjs"));
  const commandDir = path.join(ROOT, ".opencode", "command");
  for (const file of fs.readdirSync(commandDir).filter((name) => name.endsWith(".md"))) {
    const { template } = parseCommandFile(path.join(commandDir, file));
    const fallback = template.match(/\b(?:no|without|absent|bare)\b[^.;]*\b(?:use|defaults? to|means|assume)\s+(?:lite|full|ultra|off)\b/i);
    ok(`${file} names no level for a bare /lazy`, !fallback, fallback && fallback[0]);
    const equated = template.match(/\/lazy\s*\((?:lite|full|ultra|off)\b/i);
    ok(`${file} does not equate a bare /lazy with a level`, !equated, equated && equated[0]);
  }
  // Provenance is the one claim in these templates that can mislead a reader
  // about this package rather than merely about a level: the benchmark figures
  // are upstream's and were never reproduced here. The skill body said so and
  // the OpenCode template did not, so the same command answered differently
  // depending on the host.
  const gain = parseCommandFile(path.join(commandDir, "lazy-gain.md")).template;
  ok("the OpenCode gain card attributes the figures upstream", /\bupstream\b/i.test(gain), gain.slice(0, 200));
  ok("the OpenCode gain card says they are not reproduced here",
    /\bnot been reproduced\b/i.test(gain), gain.slice(0, 200));

  // The template and the plugin answer the same command, so they must not
  // contradict each other about what `/lazy default` does to the CURRENT chat.
  // The plugin stopped pinning the live level, so a chat holding no level of
  // its own now follows the new default -- and the template still said to keep
  // working at the old one.
  const lazyTemplate = parseCommandFile(path.join(commandDir, "lazy.md")).template;
  ok("the /lazy template does not promise the current chat is unchanged",
    !/keep working at the level already active/i.test(lazyTemplate)
      && !/do NOT switch anything/i.test(lazyTemplate),
    lazyTemplate.slice(0, 300));
  ok("the /lazy template names the follows-the-default case the plugin logs",
    /follows the new default/i.test(lazyTemplate), lazyTemplate.slice(0, 300));
  // Not prose-matching for its own sake: the phrase asserted here is the one
  // the plugin actually logs, so the two drift together or not at all.
  ok("the plugin logs the phrase the template promises",
    fs.readFileSync(path.join(ROOT, ".opencode", "plugins", "lazy.mjs"), "utf8")
      .includes("follows the new default"));
}

const deepDocTs = write("deepdoc.ts",
  "/**\n * A\n * B\n * C\n * D\n * E\n * @param {number} a first\n */\nexport function add(a: number) { return a; }\n");
queueTask(async () => {
  const e = await editCheckAsync({ tool_name: "Edit", tool_input: { file_path: deepDocTs, old_string: "x", new_string: " * @param {number} a first" } });
  ok("an Edit deep inside a comment reports the comment finding it created",
    e.stdout.includes("deepdoc.ts:1") && e.stdout.includes("no-typed-jsdoc"), e.stdout.slice(0, 200));
});

const floodTs = write("flood.ts", "const user = payload as User;\n".repeat(10000));
queueTask(async () => {
  const e = await editCheckAsync(toolPayload(floodTs));
  ok("a findings-heavy file still gets a capped report",
    e.stdout.includes("more on these lines, not listed."), e.stdout.slice(0, 200));
});

// Both platform launchers delegate to the same behavior-tested statusline.
for (const file of ["lazy-statusline.sh", "lazy-statusline.ps1"]) {
  const launcher = fs.readFileSync(path.join(HOOKS, file), "utf8");
  ok(`${file} uses the shared statusline`, launcher.includes("lazy-statusline.js"));
}

// The OpenCode template is what /lazy-debt actually runs there, so it has to
// carry the same marker set as the skill body.
{
  const template = fs.readFileSync(path.join(ROOT, ".opencode", "command", "lazy-debt.md"), "utf8");
  ok("the OpenCode debt template matches the skill's marker set", template.includes("<!--") && template.includes("exclude-dir"), template.slice(0, 80));
}

queueTask(async () => {
  const act = freshHome("activate");
  const activate = (env = {}, payload = '{"source":"startup"}') =>
    runHookAsync("lazy-activate.js", payload, { ...act.env, ...env });
  let a = await activate();
  eq("SessionStart exits 0", a.status, 0);
  eq("SessionStart writes the mode flag", fs.readFileSync(act.flag, "utf8"), "full");
  ok("SessionStart emits the ruleset", a.stdout.startsWith("LAZY MODE ACTIVE — level: full"));
  ok("SessionStart nudges for a missing statusline", a.stdout.includes("STATUSLINE SETUP NEEDED"));
  ok("the nudge names the statusline script", a.stdout.includes("lazy-statusline"));
  ok("the nudge flag file is written", fs.existsSync(path.join(act.home, ".claude", ".lazy-statusline-nudged")));
  a = await activate();
  ok("the statusline nudge is emitted at most once", !a.stdout.includes("STATUSLINE SETUP NEEDED"));
});

queueTask(async () => {
  const act2 = freshHome("activate-configured");
  fs.writeFileSync(act2.settings, JSON.stringify({ statusLine: { type: "command", command: "x" } }));
  const a = await runHookAsync("lazy-activate.js", "{}", act2.env);
  ok("no nudge when statusLine is already configured", !a.stdout.includes("STATUSLINE SETUP NEEDED"));
});

queueTask(async () => {
  const act3 = freshHome("activate-bom");
  fs.writeFileSync(act3.settings, "\uFEFF" + JSON.stringify({ statusLine: { type: "command", command: "x" } }));
  const a = await runHookAsync("lazy-activate.js", "{}", act3.env);
  ok("a BOM in settings.json does not defeat statusline detection", !a.stdout.includes("STATUSLINE SETUP NEEDED"));
});

queueTask(async () => {
  const act4 = freshHome("activate-off");
  fs.writeFileSync(act4.flag, "lite");
  const a = await runHookAsync("lazy-activate.js", "{}", { ...act4.env, LAZY_DEFAULT_MODE: "off" });
  eq("default off clears the flag and emits no ruleset", [a.status, a.stdout, fs.existsSync(act4.flag)], [0, "OK", false]);
});

queueTask(async () => {
  const act5 = freshHome("activate-codex");
  const codexData = path.join(act5.home, "codexdata");
  fs.mkdirSync(codexData, { recursive: true });
  const a = await runHookAsync("lazy-activate.js", "{}", { ...act5.env, PLUGIN_DATA: codexData });
  ok("codex SessionStart emits valid hookSpecificOutput JSON",
    JSON.parse(a.stdout).hookSpecificOutput.hookEventName === "SessionStart");
  ok("codex gets no statusline nudge", !a.stdout.includes("STATUSLINE SETUP NEEDED"));
  ok("codex state lands in PLUGIN_DATA", fs.readFileSync(path.join(codexData, ".lazy-active"), "utf8") === "full");
});

// --- lazy-clean.json (event wiring) -----------------------------------------

const wiring = JSON.parse(fs.readFileSync(path.join(HOOKS, "lazy-clean.json"), "utf8"));
eq("wiring declares exactly the four lifecycle events",
  Object.keys(wiring.hooks).sort(), ["PostToolUse", "SessionStart", "SubagentStart", "UserPromptSubmit"]);
const allHooks = Object.entries(wiring.hooks).flatMap(([event, groups]) =>
  groups.flatMap((g) => g.hooks.map((h) => ({ event, matcher: g.matcher, ...h }))));
for (const h of allHooks) {
  ok(`${h.event} hook is a command hook`, h.type === "command");
  ok(`${h.event} timeout is sane`, Number.isInteger(h.timeout) && h.timeout >= 5 && h.timeout <= 60, String(h.timeout));
  ok(`${h.event} has a status message`, typeof h.statusMessage === "string" && h.statusMessage.length > 0);
  const m = /^node -e "([\s\S]*)"$/.exec(h.command);
  ok(`${h.event} command is a node -e one-liner`, Boolean(m));
  if (!m) continue;
  const source = m[1].split('\\"').join('"');
  let syntaxOk = true;
  try { new vm.Script(source); } catch { syntaxOk = false; }
  ok(`${h.event} node -e source parses`, syntaxOk);
  ok(`${h.event} resolves the hook through CLAUDE_PLUGIN_ROOT`, source.includes("CLAUDE_PLUGIN_ROOT"));
  ok(`${h.event} normalizes backslash plugin roots`, source.includes("String.fromCharCode(92)"));
}
const byEvent = Object.fromEntries(allHooks.map((h) => [h.event, h]));
ok("SessionStart wires lazy-activate.js", byEvent.SessionStart.command.includes("lazy-activate.js"));
ok("SubagentStart wires lazy-subagent.js", byEvent.SubagentStart.command.includes("lazy-subagent.js"));
ok("UserPromptSubmit wires lazy-mode-tracker.js", byEvent.UserPromptSubmit.command.includes("lazy-mode-tracker.js"));
ok("PostToolUse wires edit-check.js", byEvent.PostToolUse.command.includes("edit-check.js"));
for (const script of ["lazy-activate.js", "lazy-subagent.js", "lazy-mode-tracker.js", "edit-check.js"]) {
  ok(`${script} exists on disk`, fs.existsSync(path.join(HOOKS, script)));
}
for (const source of ["startup", "resume", "clear", "compact"]) {
  ok(`SessionStart matcher covers ${source}`, new RegExp(byEvent.SessionStart.matcher).test(source));
}
// Claude Code matches tool names exactly, so the test has to anchor too: an
// unanchored .test() said the matcher covered NotebookEdit, which it does not.
const matchesTool = (tool) => new RegExp(`^(?:${byEvent.PostToolUse.matcher})$`, "u").test(tool);
for (const tool of ["Write", "Edit", "MultiEdit"]) {
  ok(`PostToolUse matcher covers ${tool}`, matchesTool(tool));
}
// NotebookEdit is deliberately out: edit-check.js filters on file extension and
// a notebook is not a TS/JS file.
for (const tool of ["Read", "Bash", "Grep", "Glob", "WebFetch", "NotebookEdit"]) {
  ok(`PostToolUse matcher skips ${tool}`, !matchesTool(tool));
}
ok("UserPromptSubmit hook fallback timer (1s) fits inside its wired timeout",
  byEvent.UserPromptSubmit.timeout * 1000 > 1000);
queueTask(async () => {
  const wireBox = freshHome("wire");
  const wired = await spawnAsync(process.execPath, ["-e", byEvent.UserPromptSubmit.command.replace(/^node -e "/, "").replace(/"$/, "").split('\\"').join('"')], {
    input: '{"prompt":"/lazy ultra"}', env: baseEnv({ ...wireBox.env, CLAUDE_PLUGIN_ROOT: ROOT }), timeout: 20000,
  });
  eq("the wired UserPromptSubmit command runs the hook for real",
    [wired.status, wired.stdout, fs.readFileSync(wireBox.flag, "utf8")],
    [0, "LAZY MODE CHANGED — level: ultra", "ultra"]);
});

const STATUSLINE = path.join(HOOKS, "lazy-statusline.sh");
const canRunBash = process.platform !== "win32" && spawnSync("bash", ["-c", "true"]).status === 0;
if (!canRunBash) {
  console.log("skip statusline tests (bash unavailable)");
} else {
  const runStatusline = (env) => spawnAsync("bash", [STATUSLINE], { env: baseEnv(env), timeout: 20000 })
    .then((res) => ({ status: res.status, out: res.stdout, err: res.stderr }));
  const makeStatuslineBox = (prefix, flagContent, configContent = undefined) => {
    const box = uniqueHome(prefix);
    if (flagContent === null) fs.rmSync(box.flag, { force: true });
    else if (flagContent !== undefined) fs.writeFileSync(box.flag, flagContent);
    if (configContent !== undefined) writeConfig(box, configContent);
    return box;
  };
  const ultraSlBox = makeStatuslineBox("sl-ultra", "ultra");
  const statuslineIsolated = (flagContent, env = {}, configContent = undefined) => {
    if (flagContent === "ultra" && configContent === undefined) {
      return runStatusline({ ...ultraSlBox.env, ...env });
    }
    const box = makeStatuslineBox("sl", flagContent, configContent);
    return runStatusline({ ...box.env, ...env });
  };

  {
    const clockBox = makeStatuslineBox("sl-oversized", "a".repeat(8 * 1024 * 1024));
    const started = Date.now();
    const res = spawnSync("bash", [STATUSLINE], { encoding: "utf8", env: baseEnv(clockBox.env), timeout: 20000 });
    const elapsed = Date.now() - started;
    const big = { status: res.status, out: res.stdout, err: res.stderr };
    ok("an oversized flag does not stall the render", elapsed < 1000, `${elapsed}ms`);
    ok("an oversized flag prints nothing", big.out === "" && big.err === "", JSON.stringify(big).slice(0, 120));
  }

  queueTask(async () => eq("statusline prints nothing with no flag file", await statuslineIsolated(null), { status: 0, out: "", err: "" }));
  queueTask(async () => ok("statusline prints [LAZY] for full", (await statuslineIsolated("full")).out.includes("[LAZY]")));
  queueTask(async () => ok("statusline prints [LAZY:ULTRA] for ultra", (await statuslineIsolated("ultra\n")).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => ok("statusline colors ultra amber", (await statuslineIsolated("ultra")).out.includes("38;5;173")));
  queueTask(async () => ok("statusline colors other levels green", (await statuslineIsolated("lite")).out.includes("38;5;108")));
  queueTask(async () => ok("statusline prints [LAZY:LITE] for lite", (await statuslineIsolated("lite")).out.includes("[LAZY:LITE]")));
  queueTask(async () => ok("statusline prints [LAZY:REVIEW] for review", (await statuslineIsolated("review")).out.includes("[LAZY:REVIEW]")));
  queueTask(async () => ok("statusline normalizes case and padding", (await statuslineIsolated("  ULTRA  ")).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => {
    const out = (await statuslineIsolated("\u2042ultra\u2042")).out;
    ok("statusline does not trim a character built from whitespace bytes", out === "", JSON.stringify(out));
  });
  ok("statusline agrees with trim() there",
    config.normalizePersistedMode("\u2042ultra\u2042".trim()) === null);
  for (const [name, pad] of [
    ["U+2000", "\u2000"], ["U+200A", "\u200a"], ["NBSP", "\u00a0"], ["U+1680", "\u1680"],
    ["U+2028", "\u2028"], ["U+202F", "\u202f"], ["U+205F", "\u205f"], ["U+3000", "\u3000"],
    ["BOM", "\ufeff"],
  ]) {
    queueTask(async () => ok(`statusline still trims ${name}`, (await statuslineIsolated(`${pad}ultra${pad}`)).out.includes("[LAZY:ULTRA]")));
  }
  queueTask(async () => ok("statusline trims a mix of them in one file",
    (await statuslineIsolated("\u3000\u2028ultra\ufeff\u00a0")).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => eq("a multi-line flag prints nothing, matching readMode",
    await statuslineIsolated("ultra\nsecond line"), { status: 0, out: "", err: "" }));
  queueTask(async () => eq("a flag of off prints nothing", await statuslineIsolated("off"), { status: 0, out: "", err: "" }));
  queueTask(async () => eq("statusline always exits 0",
    [(await statuslineIsolated("banana")).status, (await statuslineIsolated(null)).status], [0, 0]));
  queueTask(async () => {
    const box = makeStatuslineBox("sl-home-fallback", "lite");
    const res = await spawnAsync("bash", [STATUSLINE], { env: baseEnv({ HOME: box.home }), timeout: 20000 });
    ok("statusline falls back to $HOME/.claude when CLAUDE_CONFIG_DIR is unset", res.stdout.includes("[LAZY:LITE]"));
  });

  queueTask(async () => ok("statusline never echoes escape sequences from the flag file",
    !(await statuslineIsolated("\u001b[31mEVIL\u001b[0m")).out.includes("EVIL")));
  queueTask(async () => ok("statusline never echoes shell metacharacters from the flag file",
    !(await statuslineIsolated("banana; rm -rf /")).out.includes("rm")));
  queueTask(async () => ok("an unknown level prints no badge at all", (await statuslineIsolated("banana")).out === ""));

  queueTask(async () => ok("LAZY_HIDE_STATUS=1 hides the badge", (await statuslineIsolated("ultra", { LAZY_HIDE_STATUS: "1" })).out === ""));
  queueTask(async () => ok("LAZY_HIDE_STATUS=true hides the badge", (await statuslineIsolated("ultra", { LAZY_HIDE_STATUS: "true" })).out === ""));
  for (const value of ["0", "false", "FALSE", "no", "NO", ""]) {
    queueTask(async () => ok(`LAZY_HIDE_STATUS=${JSON.stringify(value)} keeps the badge`,
      (await statuslineIsolated("ultra", { LAZY_HIDE_STATUS: value })).out.includes("[LAZY:ULTRA]")));
  }
  queueTask(async () => ok("config hideStatus:true hides the badge", (await statuslineIsolated("ultra", {}, '{"hideStatus":true}')).out === ""));
  queueTask(async () => ok("LAZY_HIDE_STATUS=0 overrides config hideStatus:true",
    (await statuslineIsolated("ultra", { LAZY_HIDE_STATUS: "0" }, '{"hideStatus":true}')).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => ok("config hideStatus:false keeps the badge",
    (await statuslineIsolated("ultra", {}, '{"hideStatus":false}')).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => ok("a config without hideStatus keeps the badge",
    (await statuslineIsolated("ultra", {}, '{"defaultMode":"ultra"}')).out.includes("[LAZY:ULTRA]")));

  for (const body of [
    '{\n  "hideStatus":\n  true\n}', '{"hideStatus":true}', '{ "hideStatus" : true }', '{"hideStatus":false}',
    '{"nested":{"hideStatus":true}}',
    '{"hideStatus":false,"nested":{"hideStatus":true}}',
    '{"note":"hideStatus:true"}',
    '{"hideStatus":"true"}',
    '{"list":["hideStatus",true]}',
    '{"hideStatus":tru',
    '{"hideStatus":true garbage}',
    '{"hideStatus":true,}',
    '{"hideStatus":true',
    '{"hideStatus":true}}',
    '{"note":"x,"hideStatus":true}',
    '{"a":[1,],"hideStatus":true}',
    '{"hideStatus":true,"hideStatus":false}',
    '{"hideStatus":false,"hideStatus":true}',
    '{"defaultMode":"lite","hideStatus":true}',
    '{"list":[1,2],"hideStatus":true}',
    'garbage {"hideStatus":true}',
    '{"hideStatus":true} trailing',
    '{"deep":{"a":{"b":[1,{"c":2}]}},"hideStatus":true}',
    '{"n":-1.5e3,"hideStatus":true}',
    '{"esc":"a\\"b","hideStatus":true}',
    '{}',
    '{"hide\\u0053tatus":true}',
    '\uFEFF{"hideStatus":true}',
    '{"a":"x\\ty","hideStatus":true}',
    '{"a":"s\\/p","hideStatus":true}',
    '{"a":"\\u0041","hideStatus":true}',
    '{"a":"\\q","hideStatus":true}',
    '{"a":"\\u00zz","hideStatus":true}',
    '{"a":"x\ty","hideStatus":true}',
    '{"a":"x\ry","hideStatus":true}',
    '{"a":"x\u0000y","hideStatus":true}',
    '{"a":"x\u001fy","hideStatus":true}',
    '{"hideStatus":true,"a":"x\ty"}',
    '{}\u0001{"hideStatus":true}',
    '{"hideStatus":false}\u0001{"hideStatus":true}',
    '{"hideStatus":true}\u0001garbage',
    '{"hideStatus":true}\n{"hideStatus":true}',
    `{"pad":"${"x".repeat(60_000)}","hideStatus":true}`,
    `{"pad":"${"x".repeat(70_000)}","hideStatus":true}`,
  ]) {
    const box = makeStatuslineBox("sl-json", "ultra", body);
    const expected = withEnv(box.env, () => config.getHideStatus());
    queueTask(async () => {
      const hidden = (await runStatusline(box.env)).out === "";
      ok(`statusline agrees with getHideStatus on ${JSON.stringify(body)}`, hidden === expected);
    });
  }

  for (const [label, body] of [
    ["a NUL inside the level", "ul\u0000tra"],
    ["a trailing NUL", "ultra\u0000"],
    ["a leading NUL", "\u0000ultra"],
  ]) {
    const box = makeStatuslineBox("sl-nul", body);
    const live = withEnv(box.env, () => {
      delete require.cache[require.resolve(path.join(HOOKS, "lazy-runtime.js"))];
      delete require.cache[require.resolve(path.join(HOOKS, "lazy-config.js"))];
      return require(path.join(HOOKS, "lazy-runtime.js")).readMode();
    });
    queueTask(async () => {
      const res = await runStatusline(box.env);
      ok(`the statusline agrees with readMode on ${label}`,
        (res.out === "") === (live === null), JSON.stringify([res.out, live]));
      ok(`${label} leaks no warning into the prompt`, !/warning|null byte/i.test(res.err || ""), res.err);
    });
  }

  {
    const trimmed = [];
    for (let cp = 0; cp <= 0xffff; cp += 1) {
      const ch = String.fromCharCode(cp);
      if (ch.trim() === "" && ch !== "") trimmed.push(ch);
    }
    eq("the JS trim set is the 25 code points this asserts over", trimmed.length, 25);
    let envMismatch = 0;
    let flagMismatch = 0;
    for (const pad of trimmed) {
      for (const body of ["false", "true", "0", "no"]) {
        const value = `${pad}${body}${pad}`;
        const expected = withEnv({ ...ultraSlBox.env, LAZY_HIDE_STATUS: value }, () => config.getHideStatus());
        queueTask(async () => {
          const hidden = (await runStatusline({ ...ultraSlBox.env, LAZY_HIDE_STATUS: value })).out === "";
          if (hidden !== expected) envMismatch += 1;
        });
      }
      for (const body of ["ultra", "off"]) {
        const box = makeStatuslineBox("sl-trim", `${pad}${body}${pad}`);
        const live = withEnv(box.env, () => {
          delete require.cache[require.resolve(path.join(HOOKS, "lazy-runtime.js"))];
          delete require.cache[require.resolve(path.join(HOOKS, "lazy-config.js"))];
          return require(path.join(HOOKS, "lazy-runtime.js")).readMode();
        });
        queueTask(async () => {
          const shown = (await runStatusline(box.env)).out !== "";
          if (shown !== (live !== null && live !== "off")) flagMismatch += 1;
        });
      }
    }
    postTasks.push(() => {
      eq("the statusline trims LAZY_HIDE_STATUS exactly as getHideStatus does", envMismatch, 0);
      eq("the statusline trims the mode flag exactly as readMode does", flagMismatch, 0);
    });
  }

  queueTask(async () => {
    const padded = await statuslineIsolated("ultra".padEnd(200, " "));
    ok("a merely padded flag still prints", padded.out.includes("[LAZY:ULTRA]"), JSON.stringify(padded).slice(0, 120));
  });

  {
    const box = makeStatuslineBox("sl-appdata", "ultra", '{"hideStatus":false}');
    const appdata = path.join(box.home, "appdata");
    fs.mkdirSync(path.join(appdata, "lazy"), { recursive: true });
    fs.writeFileSync(path.join(appdata, "lazy", "config.json"), '{"hideStatus":true}');
    const expected = withEnv({ ...box.env, APPDATA: appdata }, () => config.getHideStatus());
    queueTask(async () => {
      const res = await runStatusline({ ...box.env, APPDATA: appdata });
      ok("a second config dir cannot override the picked dir's hideStatus:false", res.out.includes("[LAZY:ULTRA]"));
      ok("statusline agrees with getHideStatus when two config dirs disagree", (res.out === "") === expected);
    });
  }

  for (const value of ["False", "No", " 0 ", " ", "TRUE", "yes", "f alse", "\tno\n"]) {
    const jsHides = withEnv({ ...ultraSlBox.env, LAZY_HIDE_STATUS: value }, () => config.getHideStatus());
    queueTask(async () => {
      const shHides = (await runStatusline({ ...ultraSlBox.env, LAZY_HIDE_STATUS: value })).out === "";
      ok(`statusline agrees with getHideStatus on ${JSON.stringify(value)}`, shHides === jsHides);
    });
  }
  queueTask(async () => ok("an empty LAZY_HIDE_STATUS overrides config hideStatus:true",
    (await statuslineIsolated("ultra", { LAZY_HIDE_STATUS: "" }, '{"hideStatus":true}')).out.includes("[LAZY:ULTRA]")));

  queueTask(async () => eq("an unknown flag prints nothing, matching readMode", await statuslineIsolated("banana"), { status: 0, out: "", err: "" }));
  queueTask(async () => eq("an empty flag file prints nothing, matching readMode", await statuslineIsolated(""), { status: 0, out: "", err: "" }));
  queueTask(async () => eq("a whitespace-only flag prints nothing, matching readMode", await statuslineIsolated("   \n\n"), { status: 0, out: "", err: "" }));
  queueTask(async () => ok("surrounding whitespace is still trimmed, matching readMode",
    (await statuslineIsolated("\n  ULTRA \t\n")).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => ok("an exactly-4096-byte flag still paints the badge, matching readMode",
    (await statuslineIsolated("ultra" + " ".repeat(4091))).out.includes("[LAZY:ULTRA]")));
  queueTask(async () => eq("a 4097-byte flag prints nothing, matching readMode",
    await statuslineIsolated("ultra" + " ".repeat(4092)), { status: 0, out: "", err: "" }));
}

const PROMPT_MS = process.platform === "win32" ? 10_000 : 3000;
{
  const box = freshHome("large-noeof");
  const payload = JSON.stringify({ prompt: "/lazy ultra", padding: "}".repeat(16e6) });
  const result = await runHookNoEof("lazy-mode-tracker.js", payload, box.env);
  eq("16 MB valid input without EOF changes mode", [result.status, result.stdout],
    [0, "LAZY MODE CHANGED — level: ultra"]);
  ok("16 MB valid input retains its mode", fs.existsSync(box.flag) && fs.readFileSync(box.flag, "utf8") === "ultra");
}
queuePriority(async () => {
  const box = freshHome("noeof-tracker");
  const res = await runHookNoEof("lazy-mode-tracker.js", '{"prompt":"/lazy ultra"}', box.env);
  eq("mode-tracker recovers without EOF",
    [res.status, res.stdout, fs.readFileSync(box.flag, "utf8")],
    [0, "LAZY MODE CHANGED — level: ultra", "ultra"]);
  ok("mode-tracker exits promptly without EOF", res.ms < PROMPT_MS, `${res.ms}ms`);
});
queuePriority(async () => {
  const box = freshHome("noeof-malformed");
  const res = await runHookNoEof("lazy-mode-tracker.js", "{oops", box.env);
  eq("mode-tracker exits 0 on malformed JSON without EOF", [res.status, res.stdout], [0, ""]);
  ok("malformed JSON without EOF still exits promptly", res.ms < PROMPT_MS, `${res.ms}ms`);
});
queuePriority(async () => {
  const box = freshHome("noeof-subagent-match");
  fs.writeFileSync(box.flag, "ultra");
  const res = await runHookNoEof("lazy-subagent.js", '{"agent_type":"general-purpose"}',
    { ...box.env, LAZY_SUBAGENT_MATCHER: "general" });
  ok("subagent recovers without EOF and emits complete JSON",
    res.status === 0 && parses(res.stdout) &&
    JSON.parse(res.stdout).hookSpecificOutput.hookEventName === "SubagentStart");
  ok("subagent exits promptly without EOF", res.ms < PROMPT_MS, `${res.ms}ms`);
});
queuePriority(async () => {
  const box = freshHome("noeof-subagent-mismatch");
  fs.writeFileSync(box.flag, "ultra");
  const res = await runHookNoEof("lazy-subagent.js", '{"agent_type":"other"}',
    { ...box.env, LAZY_SUBAGENT_MATCHER: "^general$" });
  eq("subagent mismatch without EOF exits 0 silently", [res.status, res.stdout], [0, ""]);
});
queuePriority(async () => {
  const res = await runHookNoEof("edit-check.js", JSON.stringify(toolPayload(cleanTs)));
  eq("edit-check exits 0 without EOF", res.status, 0);
});
queuePriority(async () => {
  const [fullRes, res] = await Promise.all([
    editCheckAsync(toolPayload(bigTs)),
    runHookNoEof("edit-check.js", JSON.stringify(toolPayload(bigTs))),
  ]);
  const full = fullRes.stdout;
  eq("edit-check exits 0 on the no-EOF path", res.status, 0);
  ok("edit-check emits complete, parseable JSON on the no-EOF path",
    parses(res.stdout) && res.stdout.length === full.length,
    `got ${res.stdout.length} of ${full.length} bytes, parses=${parses(res.stdout)}`);
  ok("edit-check still exits promptly on the no-EOF path", res.ms < PROMPT_MS + 1000, `${res.ms}ms`);
  ok("the payload stays under a pipe buffer", full.length < 60000, String(full.length));
});
queuePriority(async () => {
  const box = freshHome("noeof-40mb-prompt");
  fs.writeFileSync(box.flag, "ultra");
  const started = Date.now();
  const res = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HOOKS, "lazy-mode-tracker.js")],
      { stdio: ["pipe", "pipe", "pipe"], env: baseEnv(box.env) });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stdin.on("error", () => {});
    const killer = setTimeout(() => child.kill("SIGKILL"), 15000);
    child.stdin.write(JSON.stringify({ prompt: "/lazy lite " + "x".repeat(40e6) }), () => {
      try { child.stdin.end(); } catch { /* already destroyed */ }
    });
    child.on("close", (status) => { clearTimeout(killer); resolve({ status, stdout }); });
  });
  eq("a 40MB prompt exits 0 without output (32MB stdin bound)", [res.status, res.stdout], [0, ""]);
  ok("a 40MB prompt does not hang", Date.now() - started < 10000, `${Date.now() - started}ms`);
  eq("a 40MB prompt does not disturb the stored mode", fs.readFileSync(box.flag, "utf8"), "ultra");
});
queuePriority(async () => {
  const box = freshHome("noeof-40mb-subagent");
  fs.writeFileSync(box.flag, "ultra");
  const res = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HOOKS, "lazy-subagent.js")],
      { stdio: ["pipe", "pipe", "pipe"], env: baseEnv({ ...box.env, LAZY_SUBAGENT_MATCHER: "general" }) });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stdin.on("error", () => {});
    const killer = setTimeout(() => child.kill("SIGKILL"), 15000);
    child.stdin.write("x".repeat(40e6), () => { try { child.stdin.end(); } catch { /* the child already exited and closed the pipe */ } });
    child.on("close", (status) => { clearTimeout(killer); resolve({ status, stdout }); });
  });
  ok("a 40MB subagent payload exits 0 and fails open", res.status === 0 && parses(res.stdout));
});

for (const host of ["native", "codex", "copilot"]) {
  const hostEnvFor = (box) => {
    const env = { ...box.env };
    if (host === "codex") env.PLUGIN_DATA = path.join(box.home, "codex-data");
    if (host === "copilot") env.COPILOT_PLUGIN_DATA = path.join(box.home, "copilot-data");
    return env;
  };
  for (const mode of ["lite", "full", "ultra", "off"]) {
    queueTask(async () => {
      const box = freshHome(`lifecycle-${host}-${mode}`);
      const env = hostEnvFor(box);
      const invoke = (script, session_id, fields) => runHookAsync(script, JSON.stringify({ session_id, ...fields }), env);
      await invoke("lazy-activate.js", "A", { source: "startup" });
      await invoke("lazy-mode-tracker.js", "A", { prompt: `/lazy ${mode}` });
      for (const source of ["compact", "resume"]) {
        const restored = await invoke("lazy-activate.js", "A", { source });
        ok(`${host}: ${source} preserves ${mode}`, mode === "off"
          ? !restored.stdout.includes("LAZY MODE ACTIVE")
          : restored.stdout.includes(`level: ${mode}`));
      }
    });
  }
  queuePriority(async () => {
    const box = freshHome(`lifecycle-${host}`);
    const env = hostEnvFor(box);
    const invoke = (script, session_id, fields) => runHookAsync(script, JSON.stringify({ session_id, ...fields }), env);
    const start = (id, source) => invoke("lazy-activate.js", id, { source });
    const command = (id, prompt) => invoke("lazy-mode-tracker.js", id, { prompt });
    await start("A", "startup");
    await command("A", "/lazy ultra");
    await start("B", "startup");
    ok(`${host}: B does not reset A`, (await start("A", "resume")).stdout.includes("level: ultra"));
    const sub = await invoke("lazy-subagent.js", "A", { agent_type: "general-purpose" });
    ok(`${host}: subagent inherits A`, host === "copilot" ? sub.stdout === "{}" : sub.stdout.includes("level: ultra"));
    const badge = await invoke("lazy-statusline.js", "A", {});
    ok(`${host}: badge reflects A rather than B`, badge.stdout.includes("[LAZY:ULTRA]"));
    await command("A", "/lazy default lite");
    ok(`${host}: default keeps A`, (await start("A", "resume")).stdout.includes("level: ultra"));
    ok(`${host}: default keeps B`, (await start("B", "resume")).stdout.includes("level: full"));
    ok(`${host}: default reaches new C`, (await start("C", "startup")).stdout.includes("level: lite"));
    ok(`${host}: clear resets A`, (await start("A", "clear")).stdout.includes("level: lite"));
    for (const id of ["../A", "a/b", "a:b", "日本語"]) {
      await start(id, "startup");
      await command(id, "/lazy ultra");
    }
    await command("a/b", "/lazy off");
    ok(`${host}: colliding sanitized names stay distinct`, (await start("a:b", "resume")).stdout.includes("level: ultra"));
  });
}

queueTask(async () => {
  const box = freshHome("unicode-session-collision");
  const invoke = (script, session_id, fields) =>
    runHookAsync(script, JSON.stringify({ session_id, ...fields }), box.env);
  const set = (session_id, mode) => invoke("lazy-mode-tracker.js", session_id, { prompt: `/lazy ${mode}` });
  const resume = (session_id) => invoke("lazy-activate.js", session_id, { source: "resume" });

  await Promise.all([
    set("\ud800", "ultra"),
    set("\ud801", "lite"),
    set("\ufffd", "off"),
  ]);
  const [r1, r2, r3] = await Promise.all([resume("\ud800"), resume("\ud801"), resume("\ufffd")]);
  ok("lone-surrogate session IDs retain independent modes",
    r1.stdout.includes("level: ultra") &&
    r2.stdout.includes("level: lite") &&
    !r3.stdout.includes("LAZY MODE ACTIVE"));
});

for (const mode of ["off", "ultra"]) {
  for (const entry of ["transform", "report", "default", "switch"]) {
    queueTask(async () => {
      const box = freshHome(`opencode-migration-${mode}-${entry}`);
      const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        import path from 'node:path';
        import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
        import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
        const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
        const legacy = stateModule.modeState(directory);
        legacy.setMode(${JSON.stringify(mode)});
        stateModule.modeState(directory, 'B').setMode('lite');
        const logs = [];
        let hooks = await plugin({client:{app:{log:({body}) => logs.push(body)}}});
        const command = arguments_ => hooks['command.execute.before']({command:'lazy', sessionID:'A', arguments:arguments_});
        const render = async sessionID => {
          const output = {system:[]};
          await hooks['experimental.chat.system.transform']({sessionID}, output);
          return output.system.join('\\n');
        };
        assert.match(await render('B'), /level: lite/);
        assert.equal(legacy.readMode(), ${JSON.stringify(mode)});
        const entry = ${JSON.stringify(entry)};
        if (entry === 'report') await command('');
        if (entry === 'default') await command('default lite');
        if (entry === 'switch') await command('full');
        const expected = entry === 'switch' ? 'full' : ${JSON.stringify(mode)};
        const output = await render('A');
        assert.equal(stateModule.modeState(directory, 'A').readMode(), expected);
        assert.equal(legacy.readMode(), null);
        assert.equal(fs.existsSync(path.join(directory, '.lazy-active')), false);
        if (expected === 'off') assert.equal(output, '');
        else assert.ok(output.includes('level: ' + expected));
        if (entry === 'report') assert.ok(logs.some(log => log.message === 'lazy ' + expected));
        hooks = await plugin();
        assert.equal(await render('A'), output);
        assert.match(await render('C'), entry === 'default' ? /level: lite/ : /level: full/);
      `], { env: baseEnv(box.env), timeout: 10000 });
      eq(`OpenCode migrates legacy ${mode} once through ${entry}`, result.status, 0);
      if (result.status !== 0) console.error(result.stderr);
    });
  }
}

for (const [mode, timing] of [["off", "published"], ["off", "claimed"], ["off", "reserved"],
  ["ultra", "published"], ["ultra", "claimed"], ["ultra", "reserved"]]) {
  queuePriority(async () => {
    const sameSession = timing !== 'published';
    const sessionID = sameSession ? 'A' : 'B';
    const box = freshHome(`opencode-concurrent-migration-${mode}-${timing}`);
    const secondSession = `
      import path from 'node:path';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
      const hooks = await plugin();
      const output = {system:[]};
      await hooks['experimental.chat.system.transform']({sessionID:${JSON.stringify(sessionID)}}, output);
      console.log(JSON.stringify({
        mode:stateModule.modeState(path.join(process.env.XDG_CONFIG_HOME, 'opencode'), ${JSON.stringify(sessionID)}).readMode(),
        instructions:output.system.join('\\n')
      }));
    `;
    const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import {spawnSync} from 'node:child_process';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
      const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
      const legacy = stateModule.modeState(directory);
      legacy.setMode(${JSON.stringify(mode)});
      const hooks = await plugin();
      const link = fs.linkSync, mkdir = fs.mkdirSync;
      let second;
      const runSecond = () => {
        const child = spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(secondSession)}],
          {env:process.env, encoding:'utf8', timeout:5000});
        assert.equal(child.status, 0, child.stderr);
        second = JSON.parse(child.stdout);
      };
      fs.mkdirSync = (target, options) => {
        const result = mkdir(target, options);
        if (${JSON.stringify(timing)} === 'reserved' && target === path.join(directory, ${JSON.stringify(qoderStateFile('A') + '.migration')})) runSecond();
        return result;
      };
      fs.linkSync = (source, target) => {
        if (${sameSession} && !second) runSecond();
        link(source, target);
        if (!second) runSecond();
      };
      const output = {system:[]};
      try {
        await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
      } finally {
        fs.linkSync = link;
        fs.mkdirSync = mkdir;
      }
      assert.equal(stateModule.modeState(directory, 'A').readMode(), ${JSON.stringify(mode)});
      if (${timing === 'reserved'}) assert.ok(second.mode === null || second.mode === ${JSON.stringify(mode)});
      else assert.equal(second.mode, ${JSON.stringify(sameSession ? mode : 'full')});
      if (second.mode === null || ${sameSession && mode === 'off'}) assert.equal(second.instructions, '');
      else assert.match(second.instructions, ${sameSession ? '/level: ultra/' : '/level: full/'});
      assert.equal(legacy.readMode(), null);
      if (${JSON.stringify(mode)} === 'off') assert.deepEqual(output.system, []);
      else assert.match(output.system.join('\\n'), /level: ultra/);
      assert.deepEqual(fs.readdirSync(directory).sort(),
        ${JSON.stringify((sameSession ? [qoderStateFile('A')] : [qoderStateFile('A'), qoderStateFile('B')]).sort())});
    `], { env: baseEnv(box.env), timeout: 15000 });
    eq(timing === 'reserved' ? `OpenCode never saves a default during ${mode} migration reservation`
      : sameSession ? `OpenCode keeps legacy ${mode} for same-session reads before publication`
      : `OpenCode migrates legacy ${mode} to only one concurrent process`, result.status, 0);
    if (result.status !== 0) console.error(result.stderr);
  });
}

for (const entry of ["timeout", "off", "ultra", "report", "default", "transform"]) {
  queuePriority(async () => {
    const box = freshHome(`opencode-reservation-retry-${entry}`);
    const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import {spawn} from 'node:child_process';
      import {once} from 'node:events';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
      const entry = ${JSON.stringify(entry)};
      const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
      const scopedPath = path.join(directory, ${JSON.stringify(qoderStateFile('A'))});
      const claimDirectory = scopedPath + '.migration';
      const claimPath = path.join(claimDirectory, 'mode');
      const ready = path.join(directory, 'contended');
      const legacy = stateModule.modeState(directory);
      legacy.setMode(entry === 'ultra' ? 'off' : 'ultra');
      fs.mkdirSync(claimDirectory);
      fs.writeFileSync(path.join(claimDirectory, 'in-progress'), 'keep');
      const owner = entry === 'timeout' ? null : spawn(process.execPath, ['--input-type=module', '-e', \`
        import fs from 'node:fs';
        import {setTimeout} from 'node:timers/promises';
        const [ready, legacy, claim, scoped, reservation] = process.argv.slice(1);
        for (let attempt = 0; !fs.existsSync(ready); attempt += 1) {
          if (attempt === 500) throw new Error('contender never attempted migration');
          await setTimeout(10);
        }
        fs.renameSync(legacy, claim);
        fs.unlinkSync(reservation + '/in-progress');
        fs.linkSync(claim, scoped);
        fs.unlinkSync(claim);
        try { fs.rmdirSync(reservation); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      \`, ready, path.join(directory, '.lazy-active'), claimPath, scopedPath, claimDirectory], {stdio:'ignore'});
      const finished = owner && once(owner, 'exit');
      const mkdir = fs.mkdirSync;
      let contended = false;
      fs.mkdirSync = (target, options) => {
        try { return mkdir(target, options); }
        catch (error) {
          if (target === claimDirectory && error.code === 'EEXIST') {
            contended = true;
            fs.writeFileSync(ready, 'ready');
          }
          throw error;
        }
      };
      const logs = [];
      const hooks = await plugin({client:{app:{log:({body}) => logs.push(body)}}});
      const output = {system:[]};
      try {
        if (entry === 'transform') await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
        else await hooks['command.execute.before']({command:'lazy', sessionID:'A',
          arguments:entry === 'report' ? '' : entry === 'default' ? 'default lite' : entry === 'timeout' ? 'off' : entry});
      } finally {
        fs.mkdirSync = mkdir;
        if (finished) {
          assert.deepEqual(await finished, [0, null]);
        }
      }
      assert.equal(contended, true);
      if (entry === 'timeout') {
        assert.equal(stateModule.modeState(directory, 'A').readMode(), null);
        assert.equal(legacy.readMode(), 'ultra');
        assert.ok(logs.some(log => log.level === 'error' && /migration.*busy/.test(log.message)));
      } else {
        assert.equal(stateModule.modeState(directory, 'A').readMode(), entry === 'off' ? 'off' : 'ultra');
        assert.equal(legacy.readMode(), null);
        assert.equal(logs.some(log => log.level === 'error'), false);
        if (entry === 'report') assert.ok(logs.some(log => log.message === 'lazy ultra'));
        if (entry === 'transform') assert.match(output.system.join('\\n'), /level: ultra/);
        if (entry === 'default') {
          assert.equal(JSON.parse(fs.readFileSync(${JSON.stringify(box.config)}, 'utf8')).defaultMode, 'lite');
        }
        assert.equal(fs.existsSync(claimDirectory), false);
      }
    `], { env: baseEnv(box.env), timeout: 10000 });
    eq(`OpenCode handles reservation contention for ${entry}`, result.status, 0);
    if (result.status !== 0) console.error(result.stderr);
  });
}

for (const mode of ["off", "ultra"]) {
  queueTask(async () => {
    const box = freshHome(`opencode-abandoned-reservation-${mode}`);
    const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
      const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
      const state = stateModule.modeState(directory, 'A');
      stateModule.modeState(directory).setMode(${JSON.stringify(mode)});
      const reservation = path.join(directory, ${JSON.stringify(qoderStateFile('A') + '.migration')});
      fs.mkdirSync(reservation);
      const hooks = await plugin();
      for (let turn = 0; turn < 2; turn++) {
        const output = {system:[]};
        await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
        assert.equal(state.readMode(), ${JSON.stringify(mode)});
        if (${mode === 'off'}) assert.deepEqual(output.system, []);
        else assert.match(output.system.join(''), /level: ultra/);
      }
      assert.equal(fs.existsSync(reservation), false);
      assert.equal(stateModule.modeState(directory).readMode(), null);
    `], { env: baseEnv(box.env), timeout: 10000 });
    eq(`OpenCode recovers an empty abandoned reservation without losing ${mode}`, result.status, 0);
    if (result.status !== 0) console.error(result.stderr);
  });
}

queueTask(async () => {
  const box = freshHome("opencode-reservation-reclaimed-before-rename");
  const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';
    import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
    const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const legacy = stateModule.modeState(directory);
    legacy.setMode('ultra');
    const rename = fs.renameSync;
    let reclaimed = false;
    fs.renameSync = (from, to) => {
      if (!reclaimed && from === path.join(directory, '.lazy-active')) {
        reclaimed = true;
        fs.rmdirSync(path.dirname(to));
      }
      return rename(from, to);
    };
    const output = {system:[]};
    try {
      const hooks = await plugin();
      await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
    } finally { fs.renameSync = rename; }
    assert.equal(reclaimed, true);
    assert.equal(stateModule.modeState(directory, 'A').readMode(), 'ultra');
    assert.equal(legacy.readMode(), null);
    assert.match(output.system.join(''), /level: ultra/);
  `], { env: baseEnv(box.env), timeout: 10000 });
  eq("OpenCode retries if a contender reclaims the reservation before rename", result.status, 0);
  if (result.status !== 0) console.error(result.stderr);
});

for (const scenario of ["absent", "corrupt", "oversized", "unscoped", "existing", "reservation-failure",
  "claim-failure", "publish-failure", "scoped-write", "invalid-claim", "claim-lost", "restore-failure", "legacy-recreated", "cleanup-failure"]) {
  queueTask(async () => {
    const box = freshHome(`legacy-migration-${scenario}`);
    const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      const scenario = ${JSON.stringify(scenario)};
      const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
      const legacyPath = path.join(directory, '.lazy-active');
      const scopedPath = path.join(directory, ${JSON.stringify(qoderStateFile('A'))});
      const claimDirectory = scopedPath + '.migration';
      const claimPath = path.join(claimDirectory, 'mode');
      const legacy = stateModule.modeState(directory);
      const state = stateModule.modeState(directory, 'A');
      const second = stateModule.modeState(directory, 'B');
      fs.mkdirSync(directory, {recursive:true});
      const original = scenario === 'corrupt' ? 'invalid' : scenario === 'oversized' ? ' '.repeat(4097) : 'ultra';
      if (scenario !== 'absent') fs.writeFileSync(legacyPath, original, {mode:0o600});
      if (scenario === 'existing') state.setMode('off');
      const rename = fs.renameSync, link = fs.linkSync, unlink = fs.unlinkSync, mkdir = fs.mkdirSync;
      const failure = Object.assign(new Error('injected migration failure'), {code:'EACCES'});
      let raced = false;
      fs.mkdirSync = (target, options) => {
        if (target === claimDirectory && scenario === 'reservation-failure') throw failure;
        return mkdir(target, options);
      };
      fs.renameSync = (from, to) => {
        if (from === legacyPath && scenario === 'claim-failure') throw failure;
        if (from === legacyPath && scenario === 'claim-lost' && !raced) {
          raced = true;
          second.migrateLegacyMode();
        }
        rename(from, to);
        if (from === legacyPath && scenario === 'scoped-write') state.setMode('lite');
        if (from === legacyPath && scenario === 'invalid-claim') fs.writeFileSync(to, 'invalid');
      };
      fs.linkSync = (from, to) => {
        if (to === scopedPath && scenario === 'legacy-recreated') fs.writeFileSync(legacyPath, 'off');
        if (to === scopedPath && ['publish-failure', 'restore-failure', 'legacy-recreated'].includes(scenario)) throw failure;
        if (to === legacyPath && scenario === 'restore-failure') throw failure;
        link(from, to);
      };
      fs.unlinkSync = file => {
        if (scenario === 'cleanup-failure') throw failure;
        unlink(file);
      };
      try {
        if (scenario === 'legacy-recreated') {
          assert.throws(() => state.migrateLegacyMode(), error => error.code === 'EEXIST');
        } else if (['reservation-failure', 'claim-failure', 'publish-failure', 'restore-failure', 'cleanup-failure'].includes(scenario)) {
          assert.throws(() => state.migrateLegacyMode(), error => error === failure);
        } else {
          (scenario === 'unscoped' ? legacy : state).migrateLegacyMode();
        }
      } finally {
        fs.renameSync = rename;
        fs.linkSync = link;
        fs.unlinkSync = unlink;
        fs.mkdirSync = mkdir;
      }
      if (scenario === 'legacy-recreated') {
        const claims = fs.readdirSync(directory).filter(file => file !== '.lazy-active');
        assert.equal(claims.length, 1);
        assert.equal(fs.readFileSync(claimPath, 'utf8'), 'ultra');
        assert.equal(legacy.readMode(), 'off');
        assert.equal(state.readMode(), 'ultra');
        second.migrateLegacyMode();
        assert.equal(second.readMode(), 'off');
      } else if (scenario === 'restore-failure' || scenario === 'cleanup-failure') {
        const claims = fs.readdirSync(directory).filter(file => file !== path.basename(scopedPath));
        assert.equal(claims.length, 1);
        assert.equal(fs.readFileSync(claimPath, 'utf8'), 'ultra');
        assert.equal(fs.existsSync(legacyPath), false);
        assert.equal(state.readMode(), 'ultra');
        if (scenario === 'restore-failure') {
          fs.renameSync(claimPath, legacyPath);
          fs.rmdirSync(claimDirectory);
          state.migrateLegacyMode();
        } else {
          fs.unlinkSync(claimPath);
          fs.rmdirSync(claimDirectory);
        }
        assert.equal(state.readMode(), 'ultra');
        assert.deepEqual(fs.readdirSync(directory), [path.basename(scopedPath)]);
      } else if (scenario === 'claim-lost') {
        assert.equal(state.readMode(), null);
        assert.equal(second.readMode(), 'ultra');
        assert.deepEqual(fs.readdirSync(directory), [${JSON.stringify(qoderStateFile('B'))}]);
      } else {
        assert.equal(state.readMode(), scenario === 'existing' ? 'off' : scenario === 'scoped-write' ? 'lite' : null);
        if (scenario === 'absent') assert.deepEqual(fs.readdirSync(directory), []);
        else {
          assert.equal(fs.existsSync(legacyPath), true);
          assert.equal(fs.readFileSync(legacyPath, 'utf8'), scenario === 'invalid-claim' ? 'invalid' : original);
        }
        assert.equal(fs.readdirSync(directory).length, ['existing', 'scoped-write'].includes(scenario) ? 2 : scenario === 'absent' ? 0 : 1);
        if (['reservation-failure', 'claim-failure', 'publish-failure'].includes(scenario)) {
          state.migrateLegacyMode();
          assert.equal(state.readMode(), 'ultra');
          assert.equal(fs.existsSync(legacyPath), false);
        }
      }
    `], { env: baseEnv(box.env), timeout: 10000 });
    eq(`legacy migration preserves state for ${scenario}`, result.status, 0);
    if (result.status !== 0) console.error(result.stderr);
  });
}

for (const mode of ["off", "ultra"]) {
  queueTask(async () => {
    const box = freshHome(`migration-read-handoff-${mode}`);
    const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
      const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
      const scopedPath = path.join(directory, ${JSON.stringify(qoderStateFile('A'))});
      const claimDirectory = scopedPath + '.migration';
      const claimPath = path.join(claimDirectory, 'mode');
      stateModule.modeState(directory).setMode(${JSON.stringify(mode)});
      fs.mkdirSync(claimDirectory);
      fs.renameSync(path.join(directory, '.lazy-active'), claimPath);
      const stat = fs.statSync;
      let published = false;
      fs.statSync = (file, ...args) => {
        if (file === scopedPath && !published) {
          published = true;
          fs.linkSync(claimPath, scopedPath);
          fs.unlinkSync(claimPath);
          fs.rmdirSync(claimDirectory);
          throw Object.assign(new Error('scope was absent before publication'), {code:'ENOENT'});
        }
        return stat(file, ...args);
      };
      try {
        assert.equal(stateModule.modeState(directory, 'A').readMode(), ${JSON.stringify(mode)});
        assert.equal(published, true);
      } finally {
        fs.statSync = stat;
      }
      assert.deepEqual(fs.readdirSync(directory), [path.basename(scopedPath)]);
    `], { env: baseEnv(box.env), timeout: 10000 });
    eq(`session read retains ${mode} when publication finishes between reads`, result.status, 0);
    if (result.status !== 0) console.error(result.stderr);
  });
}

queueTask(async () => {
  const box = freshHome("opencode-migration-retry");
  const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';
    import stateModule from ${JSON.stringify(pathToFileURL(path.join(HOOKS, 'lazy-state.js')).href)};
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
    const directory = path.join(process.env.XDG_CONFIG_HOME, 'opencode');
    const legacy = stateModule.modeState(directory);
    legacy.setMode('ultra');
    const blocked = path.join(directory, ${JSON.stringify(qoderStateFile('A'))});
    fs.mkdirSync(blocked);
    const logs = [];
    const hooks = await plugin({client:{app:{log:({body}) => logs.push(body)}}});
    const output = {system:['upstream']};
    await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
    await hooks['command.execute.before']({command:'lazy', sessionID:'A', arguments:'default off'});
    assert.deepEqual(output.system, ['upstream']);
    assert.equal(legacy.readMode(), 'ultra');
    assert.equal(fs.existsSync(path.join(process.env.XDG_CONFIG_HOME, 'lazy', 'config.json')), false);
    assert.ok(logs.some(log => log.level === 'error' && /migrat/.test(log.message)));
    fs.rmdirSync(blocked);
    await hooks['experimental.chat.system.transform']({sessionID:'A'}, output);
    assert.match(output.system.join('\\n'), /level: ultra/);
    assert.equal(stateModule.modeState(directory, 'A').readMode(), 'ultra');
    assert.equal(legacy.readMode(), null);
  `], { env: baseEnv(box.env), timeout: 10000 });
  eq("OpenCode preserves legacy state and retries a failed migration", result.status, 0);
  if (result.status !== 0) console.error(result.stderr);
});

queueTask(async () => {
  const box = freshHome("opencode-session-lifecycle");
  const result = await spawnAsync(process.execPath, ["--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import plugin from ${JSON.stringify(pathToFileURL(path.join(ROOT, '.opencode/plugins/lazy.mjs')).href)};
    let hooks = await plugin();
    const command = (sessionID, arguments_) => hooks['command.execute.before']({command:'lazy', sessionID, arguments:arguments_});
    const render = async (sessionID, output = {system:['upstream']}) => {
      await hooks['experimental.chat.system.transform']({sessionID}, output);
      return output;
    };
    const level = async id => (await render(id)).system.join('\\n');
    await render('B');
    await command('A', 'ultra');
    assert.match(await level('A'), /level: ultra/);
    assert.match(await level('B'), /level: full/);
    await command('A', 'default lite');
    assert.match(await level('A'), /level: ultra/);
    assert.match(await level('B'), /level: full/);
    assert.match(await level('C'), /level: lite/);
    const output = await render('A');
    await render('A', output);
    assert.equal(output.system.length, 2);
    assert.equal(output.system[0], 'upstream');
    await command('A', 'off');
    await render('A', output);
    assert.deepEqual(output.system, ['upstream']);
    hooks = await plugin();
    assert.doesNotMatch(await level('A'), /LAZY MODE ACTIVE/);
    assert.match(await level('B'), /level: full/);
    await command('a/b', 'ultra');
    await command('a:b', 'off');
    assert.match(await level('a/b'), /level: ultra/);
    assert.doesNotMatch(await level('a:b'), /LAZY MODE ACTIVE/);
  `], { env: baseEnv(box.env), timeout: 10000 });
  eq("OpenCode isolates sessions, retains defaults/off across restart, and replaces its own injection", result.status, 0);
  if (result.status !== 0) console.error(result.stderr);
});

queuePriority(async () => {
  const box = freshHome("scoped-no-eof");
  await runHookAsync("lazy-activate.js", '{"session_id":"A","source":"startup"}', box.env);
  await runHookAsync("lazy-mode-tracker.js", '{"session_id":"A","prompt":"/lazy ultra"}', box.env);
  await Promise.all([
    ["lazy-activate.js", '{"session_id":"A","source":"compact"}'],
    ["lazy-subagent.js", '{"session_id":"A","agent_type":"general-purpose"}'],
    ["lazy-statusline.js", '{"session_id":"A"}'],
  ].map(async ([script, payload]) => {
    const result = await runHookNoEof(script, payload, box.env);
    ok(`${script}: scoped input without EOF retains its level`, result.status === 0 && /ultra/i.test(result.stdout));
    ok(`${script}: scoped input without EOF is bounded`, result.ms < PROMPT_MS);
  }));
  const bom = await runHookAsync("lazy-activate.js", '\uFEFF{"session_id":"A","source":"resume"}', box.env);
  ok("a BOM-prefixed resume retains scoped mode", bom.stdout.includes("level: ultra"));
  for (const payload of ['{oops', 'null', '[]', '{"source":"startup","session_id":{}}']) {
    await runHookAsync("lazy-activate.js", payload, box.env);
    const result = await runHookAsync("lazy-activate.js", '{"session_id":"A","source":"resume"}', box.env);
    ok(`malformed or unidentified input cannot reset A: ${payload}`, result.stdout.includes("level: ultra"));
  }
});

if (process.platform !== "win32") {
  queueTask(async () => {
    const box = freshHome("statusline-fifo");
    fs.writeFileSync(box.flag, "ultra");
    fs.mkdirSync(path.dirname(box.config), { recursive: true });
    const fifo = await spawnAsync("mkfifo", [box.config]);
    eq("FIFO regression fixture created", fifo.status, 0);
    if (fifo.status === 0) {
      const badge = await spawnAsync("bash", [STATUSLINE], { input: "{}", env: baseEnv(box.env), timeout: 2000 });
      ok("a config FIFO cannot block the badge", badge.status === 0 && badge.stdout.includes("[LAZY:ULTRA]"));
    }
  });
}

queuePriority(async () => {
  const box = freshHome("concurrent-sessions");
  const writes = await Promise.all(Array.from({ length: 12 }, (_, i) => {
    const session_id = i % 2 ? "A" : "B";
    const mode = i % 2 ? "ultra" : "lite";
    return runHookNoEof("lazy-mode-tracker.js", JSON.stringify({ session_id, prompt: `/lazy ${mode}` }), box.env);
  }));
  ok("concurrent session writers exit successfully", writes.every((result) => result.status === 0));
  for (const [session_id, mode] of [["A", "ultra"], ["B", "lite"]]) {
    const result = await runHookAsync("lazy-activate.js", JSON.stringify({ session_id, source: "resume" }), box.env);
    ok(`concurrent writers retain ${session_id}'s ${mode}`, result.stdout.includes(`level: ${mode}`));
  }
  const filesInClaude = fs.readdirSync(path.join(box.home, ".claude"));
  ok("atomic session writes leave no temporary files", filesInClaude.every((file) => !/\.\d+\.[a-f0-9]{12}$/u.test(file)));
});

queueTask(async () => {
  const box = freshHome("qoder-inherited-off");
  writeConfig(box, '{"defaultMode":"off"}');
  const prompt = (id, text) => runHookAsync("lazy-mode-tracker.js", JSON.stringify({ prompt: text }), { ...box.env, QODER_SESSION_ID: id });
  eq("Qoder A starts silently with default off", (await prompt("A", "hello")).stdout, "");
  await prompt("B", "/lazy default ultra");
  eq("Qoder B cannot re-enable A's inherited off", (await prompt("A", "hello")).stdout, "");
  ok("Qoder new C receives B's default", (await prompt("C", "hello")).stdout.includes("level: ultra"));
});

await runPool([...priorityTasks, ...asyncTasks]);
for (const verify of postTasks) verify();

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
