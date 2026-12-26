#!/usr/bin/env node
// End-to-end tests for the slop-check CLI: argument handling, exit codes, and
// the parts of file collection the rule-level tests in
// skills/slop-check/scripts/check.test.mjs never exercise.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { chmodSync, existsSync, linkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECKER = join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "slop-check", "scripts", "check.mjs");
const root = mkdtempSync(join(tmpdir(), "slop-cli-"));
const SLOP = "const user = payload as User;\n";

const execFileAsync = promisify(execFile);

function spawnAsync(executable, args, { cwd, env, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    const timer = timeout ? setTimeout(() => child.kill("SIGTERM"), timeout) : null;
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      reject(error);
    });
    child.on("close", (status, signal) => {
      if (timer) clearTimeout(timer);
      resolve({ status, signal, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
    });
  });
}

function run(args, cwd = root) {
  return spawnAsync(process.execPath, [CHECKER, ...args], { cwd });
}

const checks = [];
function check(description, fn) {
  checks.push({ description, fn });
}

function write(name, contents) {
  const target = join(root, name);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents);
  return target;
}

write("slop.ts", SLOP);
write("clean.ts", "export const answer = 42;\n");
write("notes.md", SLOP);
write("types.d.ts", SLOP);
write("node_modules/pkg/index.ts", SLOP);
write("nested/deep/slop.ts", SLOP);
write("big.ts", SLOP.padEnd(1_000_001));
write("mixed.ts", "if (!!ready) { go(); }\nconst copy = JSON.parse(JSON.stringify(state));\nconst user = payload as User;\n");
write("-dash.ts", "const value: any = 1;\n");
write("disable-me.ts", SLOP);
write("ignored.ts", `// slop-check-ignore require-safety-comment-for-type-assertion -- parsed at the boundary above\n${SLOP}`);

check("exit 1 and one finding for a sloppy file", async () => {
  const result = await run(["slop.ts"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /slop\.ts:1:22 type assertion review/u);
  assert.doesNotMatch(result.stdout, /require-safety-comment/u);
  assert.match(result.stdout, /1 finding in 1 file/u);
});

check("exit 0 for a clean file", async () => {
  const result = await run(["clean.ts"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean \(1 file checked\)/u);
});

check("--exclude-file matches exact files across relative and absolute paths", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-exclude-"));
  try {
    mkdirSync(join(dir, "src"));
    for (const name of ["fixture.ts", "src/fixture.ts", "fixture.ts.extra.ts"])
      writeFileSync(join(dir, name), "export const value: any = 1;\n");
    const exclusions = ["--exclude-file=./fixture.ts", `--exclude-file=${join(dir, "fixture.ts")}`];
    const result = await run([".", "--json", ...exclusions], dir);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(finding => finding.path.replaceAll("\\", "/")).sort(),
      ["fixture.ts.extra.ts", "src/fixture.ts"]);
    assert.match((await run([".", ...exclusions], dir)).stdout, /1 excluded/u);
    const explicit = await run([join(dir, "fixture.ts"), "--exclude-file=fixture.ts"], dir);
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.match(explicit.stdout, /0 files checked, 1 excluded/u);
    try {
      symlinkSync(join(dir, "fixture.ts"), join(dir, "alias.ts"), "file");
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"].includes(error.code)) throw error;
      console.log("skip exclusion alias (symlinks unavailable)");
      return;
    }
    assert.equal((await run(["fixture.ts", "--exclude-file=alias.ts"], dir)).status, 0);
    assert.equal((await run(["alias.ts", "--exclude-file=fixture.ts"], dir)).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("--exclude-file rejects missing files, directories, globs and empty paths", async () => {
  for (const path of ["absent.ts", ".", "*.ts", ""]) {
    const result = await run(["clean.ts", `--exclude-file=${path}`]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--exclude-file must name an existing file/u);
    assert.doesNotMatch(result.stdout, /clean/u);
  }
});

check("--exclude-file follows hard links regardless of collection order", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-exclude-hardlink-"));
  try {
    writeFileSync(join(dir, "control.ts"), "export const value: any = 1;\n");
    try {
      linkSync(join(dir, "control.ts"), join(dir, "alias.ts"));
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"].includes(error.code)) throw error;
      console.log("skip exclusion hard link (links unavailable)");
      return;
    }
    for (const targets of [["alias.ts", "control.ts"], ["control.ts", "alias.ts"], ["."]]) {
      const result = await run([...targets, "--exclude-file=control.ts"], dir);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /0 files checked, 1 excluded/u);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("ordinary scans do not resolve source realpaths without exclusions or --since", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-no-realpath-"));
  try {
    writeFileSync(join(dir, "plain-source.ts"), "export const value = 1;\n");
    const preload = join(dir, "observe.cjs");
    writeFileSync(preload, `const fs = require('node:fs');
const observe = realpath => (file, ...args) => {
  if (String(file).endsWith('plain-source.ts')) console.error('unexpected source realpath');
  return realpath(file, ...args);
};
const realpath = fs.realpathSync;
fs.realpathSync = observe(realpath);
fs.realpathSync.native = observe(realpath.native);
require('node:module').syncBuiltinESMExports();
`);
    const result = await spawnAsync(process.execPath, ["--require", preload, CHECKER, "plain-source.ts"],
      { cwd: dir, encoding: "utf8", timeout: 5000 });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /unexpected source realpath/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("--exclude-file after -- remains a literal target path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-exclude-literal-"));
  try {
    writeFileSync(join(dir, "--exclude-file=fixture.ts"), "export const value: any = 1;\n");
    const result = await run(["--", "--exclude-file=fixture.ts"], dir);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /no-any/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("repository scan excludes only the two benchmark controls and still finds new any", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-repo-scope-"));
  const packageRoot = join(dirname(CHECKER), "..", "..", "..");
  const script = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")).scripts["slop-check"];
  const commands = script.split(" && ").map(command => command.split(" ").slice(1));
  const args = commands[1].slice(1);
  const gate = async (extra = [], scannerFlags = []) => {
    let scan;
    for (const [index, command] of commands.entries()) {
      const argv = index === 1 ? [...scannerFlags, CHECKER, ...args, ...extra] : command;
      const result = await spawnAsync(process.execPath, argv, { cwd: dir, timeout: 5000 });
      if (result.status !== 0) return result;
      if (index === 1) scan = result;
    }
    return scan;
  };
  try {
    for (const target of args.filter(arg => !arg.startsWith("-"))) {
      mkdirSync(dirname(join(dir, target)), { recursive: true });
      if (target.endsWith(".mjs")) writeFileSync(join(dir, target), "");
      else mkdirSync(join(dir, target), { recursive: true });
    }
    writeFileSync(join(dir, commands[0][0]), readFileSync(join(packageRoot, commands[0][0])));
    for (const variant of ["train", "heldout"]) {
      const path = `benchmarks/results/skill-tokens-20261006/grading/known-good-${variant}.ts`;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), readFileSync(join(packageRoot, path)));
    }
    const controls = await run(["benchmarks", "--json"], dir);
    assert.equal(controls.status, 1, controls.stderr);
    const findings = JSON.parse(controls.stdout);
    assert.equal(findings.length, 12);
    assert.equal(findings.every(finding => finding.rule === "no-any"), true);
    const clean = await gate(["--json"]);
    assert.equal(clean.status, 0, clean.stderr);
    assert.deepEqual(JSON.parse(clean.stdout), []);
    assert.match((await gate()).stdout, /2 excluded/u);
    for (const variant of ["train", "heldout"]) {
      const path = join(dir, `benchmarks/results/skill-tokens-20261006/grading/known-good-${variant}.ts`);
      const original = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
      writeFileSync(path, original.replaceAll("\n", "\r\n"));
      assert.equal((await gate()).status, 0, "CRLF checkouts preserve the control source");
      for (const added of ["export const extra: any = 1;\n", "const clone = JSON.parse(JSON.stringify(input));\n"]) {
        writeFileSync(path, original + added);
        const edited = await gate();
        assert.equal(edited.status, 1, `${variant} control edits must fail before exclusion`);
        assert.match(edited.stderr, /control changed/u);
      }
      writeFileSync(path, original);
      const preload = join(dir, "edit-control.cjs");
      writeFileSync(preload, `require('node:fs').appendFileSync(${JSON.stringify(path)}, 'const clone = JSON.parse(JSON.stringify(input));\\n');\n`);
      const during = await gate([], ["--require", preload]);
      assert.equal(during.status, 1, `${variant} control edits during the scan must fail`);
      assert.match(during.stderr, /control changed/u);
      writeFileSync(path, original);
    }
    const violations = [
      "hooks/new-code.ts",
      "benchmarks/new-code.ts",
      "benchmarks/results/skill-tokens-20261006/grading/new-code.ts",
      "benchmarks/results/other/grading/known-good-train.ts",
      "tests/cli.test.mjs",
    ];
    for (const path of violations) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), path.endsWith(".ts") ? "export const value: any = 1;\n" : "const value = JSON.parse(JSON.stringify(input));\n");
    }
    const failed = await gate(["--json"]);
    assert.equal(failed.status, 1, failed.stderr);
    assert.deepEqual(JSON.parse(failed.stdout).map(finding => [finding.path.replaceAll("\\", "/"), finding.rule]).sort(),
      violations.map(path => [path, path.endsWith(".ts") ? "no-any" : "no-json-clone"]).sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The checker is a text scanner, not the compiler, so it is independent of the
// installed TypeScript version, including the native TypeScript 7 `tsc`. Syntax
// that current compilers accept must scan cleanly and must not hide slop after it.
const MODERN_TS = `import config from './config.json' with { type: 'json' };
import type { User } from './user.ts';

export namespace Limits {
  export const max = 10;
}

const routes = {
  home: '/',
  user: '/users/:id',
} as const satisfies Record<string, string>;

export class Session {
  accessor user: User | undefined;
  #token: string;
  constructor(token: string) { this.#token = token; }
  [Symbol.dispose]() { this.#token = ''; }
}

export function open(token: string) {
  using session = new Session(token);
  return config.page === 'home' ? routes.home : session.user?.name;
}

export const first = <const T extends readonly unknown[]>(items: T) => items[0];
`;
// A separate directory keeps these files out of the directory-scan expectations.
const modernRoot = mkdtempSync(join(tmpdir(), "slop-modern-"));
writeFileSync(join(modernRoot, "modern.mts"), MODERN_TS);
writeFileSync(join(modernRoot, "modern-slop.mts"), `${MODERN_TS}${SLOP}`);

check("current TypeScript syntax scans clean", async () => {
  const result = await run(["modern.mts"], modernRoot);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /clean \(1 file checked\)/u);
});

check("slop after current TypeScript syntax is still found", async () => {
  const result = await run(["modern-slop.mts"], modernRoot);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /modern-slop\.mts:26:22 type assertion review/u);
});

check("exit 2 when a path cannot be read", async () => {
  const result = await run([join(root, "does-not-exist.ts")]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read/u);
});

check("a failed path outranks a clean scan", async () => {
  const result = await run(["clean.ts", join(root, "does-not-exist.ts")]);
  assert.equal(result.status, 2);
});

check("the same file listed twice is linted once", async () => {
  const result = await run(["slop.ts", "./slop.ts", join(root, "slop.ts")]);
  assert.match(result.stdout, /1 finding in 1 file/u);
});

check("a directory scan skips node_modules, .d.ts, and non-source files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-dir-scan-"));
  try {
    for (const [name, body] of [
      ["slop.ts", SLOP],
      ["clean.ts", "export const answer = 42;\n"],
      ["notes.md", SLOP],
      ["types.d.ts", SLOP],
      ["node_modules/pkg/index.ts", SLOP],
      ["nested/deep/slop.ts", SLOP],
      ["big.ts", SLOP.padEnd(1_000_001)],
    ]) {
      const target = join(dir, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body);
    }
    const result = await run(["."], dir);
    const paths = [...result.stdout.matchAll(/^\s+(\S+?):\d+:\d+ /gmu)]
      .map((match) => match[1].replaceAll("\\", "/"));
    assert.deepEqual([...new Set(paths)].sort(), ["nested/deep/slop.ts", "slop.ts"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("a file that stats but cannot be read is a failed scan, not a finding", async () => {
  // EIO on the first read, and unlike a chmod it does not depend on the uid, so
  // this still covers the read guard in a root CI container.
  if (process.platform !== "linux") {
    console.log("skip unreadable file, EIO (linux-only fixture)");
    return;
  }
  const dir = join(root, "unreadable-eio");
  mkdirSync(dir, { recursive: true });
  try {
    symlinkSync("/proc/self/mem", join(dir, "eio.ts"), "file");
    const result = await run([join(dir, "eio.ts"), "clean.ts"]);
    assert.equal(result.status, 2, `${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /cannot read/u);
    assert.doesNotMatch(result.stderr, /EIO/u, "the scan reports the path, it does not crash");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("a directory that cannot be listed is a failed scan, not a crash", async () => {
  const dir = join(root, "unreadable-dir");
  const sub = join(dir, "sub");
  mkdirSync(sub, { recursive: true });
  try {
    writeFileSync(join(dir, "top.ts"), SLOP);
    writeFileSync(join(sub, "hidden.ts"), SLOP);
    chmodSync(sub, 0o000);
    try {
      readFileSync(join(sub, "hidden.ts"));
      console.log("skip unlistable directory (mode bits do not apply to this user)");
      return;
    } catch { /* denied, which is the case under test */ }
    const result = await run([dir]);
    assert.equal(result.status, 2, `${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /cannot read/u);
    // The readable half of the tree is still reported, not thrown away.
    assert.match(result.stdout, /top\.ts:1:22 type assertion review/u);
  } finally {
    chmodSync(sub, 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
});

check("the size cap reports unscanned files without changing finding or exit contracts", async () => {
  const atCap = write("at-cap.ts", SLOP.padEnd(1_000_000));
  const skipped = await run(["big.ts"]);
  assert.equal(skipped.status, 0);
  assert.match(skipped.stdout, /no coverage \(0 files checked, skipped 1 file over 1000000 bytes\)/u);
  const mixed = await run(["--json", atCap, "big.ts", "big.ts"]);
  assert.equal(mixed.status, 1);
  assert.deepEqual(JSON.parse(mixed.stdout).map(f => f.path), [atCap]);
  assert.match(mixed.stderr, /^slop-check: skipped 1 file over 1000000 bytes\s*$/u);
});

check("only oversized files included in the scan scope earn a size notice", async () => {
  const files = ["types.d.ts", "notes.md", "large.test.ts"].map(name => write("size-scope/" + name, SLOP.padEnd(1_000_001)));
  const result = await run(["--json", "--source-only", "--exclude-file=big.ts", "big.ts", ...files]);
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), []);
  assert.equal(result.stderr, "");
});

check("--json emits parseable findings and stays quiet otherwise", async () => {
  const result = await run(["slop.ts", "--json"]);
  const findings = JSON.parse(result.stdout);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "require-safety-comment-for-type-assertion");
  assert.equal(findings[0].line, 1);
  assert.equal(findings[0].severity, "review");
  assert.doesNotMatch(result.stdout, /slop-check:/u);
});

check("findings are grouped by whether the fix needs judgment", async () => {
  // Dropping `!!` in a condition is the whole fix and changes nothing else,
  // which is what the mechanical tier claims; the assertion below needs a human.
  const result = await run(["mixed.ts"]);
  const fix = result.stdout.indexOf("Fix (mechanical");
  const review = result.stdout.indexOf("Review (heuristic");
  assert.ok(fix >= 0 && review > fix, result.stdout);
  assert.ok(result.stdout.indexOf("no-double-negation-condition") < review, "mechanical findings come first");
  assert.ok(result.stdout.indexOf("no-json-clone") > review, "a clone that is not equivalent is not mechanical");
});

check("a repeated message is stated once, on its first finding", async () => {
  write("repeated.ts", "const a: any = 1;\nconst b: any = 2;\nconst enhancedFetch = wrap(fetch);\nconst enhancedLoad = wrap(load);\n");
  const result = await run(["repeated.ts"]);
  assert.equal(result.stdout.split("`any` disables the type system").length - 1, 1, result.stdout);
  assert.match(result.stdout, /repeated\.ts:2:10 no-any\n/u);
  assert.match(result.stdout, /"enhancedFetch" is named/u);
  assert.match(result.stdout, /"enhancedLoad" is named/u);
});

check("--summary replaces findings with the per-rule tally", async () => {
  const result = await run(["mixed.ts", "--summary"]);
  assert.match(result.stdout, /1 no-json-clone/u);
  assert.doesNotMatch(result.stdout, /disables the type system|lossy, slow clone/u);
  assert.equal(result.status, 1);
});

check("assertion tallies use a neutral display name while retaining the legacy ID", async () => {
  const summary = await run(["slop.ts", "--summary"]);
  assert.equal(summary.status, 1);
  assert.match(summary.stdout, /1 type assertion review/u);
  assert.doesNotMatch(summary.stdout, /safety-comment/u);
  const json = await run(["slop.ts", "--summary", "--json"]);
  assert.equal(JSON.parse(json.stdout)[0].rule, "require-safety-comment-for-type-assertion");
  const disabled = await run(["slop.ts", "--summary", "--disable=require-safety-comment-for-type-assertion"]);
  assert.equal(disabled.status, 0);
  assert.match(disabled.stdout, /1 suppressed/u);
  const alias = await run(["slop.ts", "--summary", "--disable=type-assertion-review"]);
  assert.equal(alias.status, 0, alias.stderr);
  assert.equal(alias.stderr, "");
  assert.match(alias.stdout, /1 suppressed/u);
  const explained = await run(["--explain=type-assertion-review"]);
  assert.equal(explained.status, 0, explained.stderr);
  assert.match(explained.stdout, /^slop-check: require-safety-comment-for-type-assertion\n/u);
});

check("--source-only skips test files and reports how many it skipped", async () => {
  const dir = mkdtempSync(join(root, "split-"));
  writeFileSync(join(dir, "app.ts"), SLOP);
  writeFileSync(join(dir, "app.test.ts"), SLOP);
  mkdirSync(join(dir, "tests"));
  writeFileSync(join(dir, "tests", "helper.ts"), SLOP);
  const all = await run([dir]);
  assert.equal(all.status, 1);
  assert.match(all.stdout, /3 findings in 3 files, 2 in test files\n$/u);
  const source = await run([dir, "--source-only"]);
  assert.equal(source.status, 1);
  assert.match(source.stdout, /app\.ts:1:22/u);
  assert.doesNotMatch(source.stdout, /app\.test\.ts|helper\.ts/u);
  assert.match(source.stdout, /1 finding in 1 file, 2 test files skipped\n$/u);
  rmSync(join(dir, "app.ts"));
  const none = await run([dir, "--source-only"]);
  assert.equal(none.status, 0);
  assert.match(none.stdout, /no coverage \(0 files checked, 2 test files skipped\)/u);
});

check("test-file classification ignores test-named directories above the scanned project", async () => {
  const project = join(mkdtempSync(join(root, "ancestor-")), "tests", "project");
  mkdirSync(join(project, "tests"), { recursive: true });
  writeFileSync(join(project, "app.ts"), SLOP);
  writeFileSync(join(project, "tests", "helper.ts"), SLOP);
  for (const target of [join(project, "app.ts"), project, "."]) {
    const result = await run([target, "--source-only"], project);
    assert.equal(result.status, 1, `${target}: ${result.stdout}`);
    assert.match(result.stdout, /app\.ts:1:22/u, target);
    assert.doesNotMatch(result.stdout, /helper\.ts/u, target);
  }
  const mockComment = "// Mock response captured from the billing sandbox.\nexport const body = 1;\n";
  writeFileSync(join(project, "billing.ts"), mockComment);
  writeFileSync(join(project, "tests", "billing.ts"), mockComment);
  const comments = await run([join(project, "billing.ts"), join(project, "tests", "billing.ts")], project);
  assert.match(comments.stdout, /^ {2}billing\.ts:1:1 no-filler-comments|\/project\/billing\.ts:1:1 no-filler-comments/mu, comments.stdout);
  assert.doesNotMatch(comments.stdout, /tests\/billing\.ts:1:1/u, comments.stdout);
  rmSync(join(project, "billing.ts"));
  rmSync(join(project, "tests", "billing.ts"));
  await execFileAsync("git", ["init", "-q"], { cwd: project });
  writeFileSync(join(project, "README.md"), "fixture\n");
  await execFileAsync("git", ["add", "README.md"], { cwd: project });
  await execFileAsync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "base"], { cwd: project });
  const since = await run(["--since=HEAD", "--source-only"], project);
  assert.equal(since.status, 1, since.stdout + since.stderr);
  assert.match(since.stdout, /1 finding in 1 file, 1 test file skipped\n$/u);
});

check("a linked project path preserves ignored and test-file scope without changing reported paths", async () => {
  const project = mkdtempSync(join(root, "linked-project-"));
  const alias = join(root, "workspace-link");
  try {
    symlinkSync(project, alias, "dir");
  } catch {
    console.log("skip linked project (directory links unavailable)");
    return;
  }
  await execFileAsync("git", ["init", "-q"], { cwd: project });
  mkdirSync(join(project, "..src", "tests"), { recursive: true });
  mkdirSync(join(project, "..generated"));
  const caseInsensitive = existsSync(join(project, "..SRC", "TESTS"));
  symlinkSync(join("..src", caseInsensitive ? "TESTS" : "tests"), join(project, "aaa-tests-link"), "dir");
  symlinkSync(caseInsensitive ? "..GENERATED" : "..generated", join(project, "aab-build-link"), "dir");
  writeFileSync(join(project, ".gitignore"), "..generated/\n");
  for (const file of ["app.ts", "..src/tests/helper.ts", "..generated/output.ts"]) {
    writeFileSync(join(project, file), SLOP);
  }
  for (const path of [project, alias]) {
    const tree = await run([path, "--source-only", "--json"], project);
    assert.equal(tree.status, 1, tree.stderr);
    assert.deepEqual(JSON.parse(tree.stdout).map(finding => finding.path), [join(path, "app.ts")]);
    const test = await run([join(path, "..src", "tests", "helper.ts"), "--source-only"], project);
    assert.equal(test.status, 0, test.stdout);
    assert.match(test.stdout, /1 test file skipped/u);
    assert.equal((await run([join(path, "..generated", "output.ts")], project)).status, 1);
    assert.equal((await run([join(path, "aaa-tests-link"), "--source-only"], project)).status, 0);
    assert.equal((await run([join(path, "aab-build-link"), "--source-only"], project)).status, 0);
  }
  writeFileSync(join(project, "..src", "tests", "fixture"), SLOP);
  symlinkSync(join("..src", "tests", "fixture"), join(project, "linked.ts"), "file");
  const outside = await run([alias, "--source-only", "--json"], join(root, "nested"));
  assert.equal(outside.status, 1, outside.stderr);
  assert.ok(!JSON.parse(outside.stdout).some(finding => finding.path === join(alias, "linked.ts")), outside.stdout);
});

check("directory scans skip gitignored build output but scan it when named", async () => {
  const repo = mkdtempSync(join(root, "ignored-"));
  mkdirSync(join(repo, "lib"));
  writeFileSync(join(repo, ".gitignore"), "lib/\n");
  writeFileSync(join(repo, "app.ts"), SLOP);
  writeFileSync(join(repo, "lib", "app.js"), "const value = /** @type {User} */ (payload); const a = JSON.parse(JSON.stringify(value));\n");
  await execFileAsync("git", ["init", "-q"], { cwd: repo });
  const tree = await run(["."], repo);
  assert.equal(tree.status, 1, tree.stdout);
  assert.match(tree.stdout, /app\.ts:1:22/u);
  assert.doesNotMatch(tree.stdout, /lib[\\/]app\.js/u);
  assert.match(tree.stdout, /1 finding in 1 file, 1 gitignored path skipped\n$/u);
  const named = await run([join("lib", "app.js")], repo);
  assert.equal(named.status, 1, named.stdout);
  assert.match(named.stdout, /no-json-clone/u);
  assert.doesNotMatch(named.stdout, /gitignored/u);
  const directory = await run(["lib"], repo);
  assert.equal(directory.status, 0, directory.stdout);
  assert.match(directory.stdout, /no coverage \(0 files checked, 1 gitignored path skipped\)/u);
  mkdirSync(join(repo, "lib", "nested"));
  writeFileSync(join(repo, "lib", "nested", "deep.ts"), SLOP);
  const nested = await run([join("lib", "nested")], repo);
  assert.equal(nested.status, 0, nested.stdout);
  assert.match(nested.stdout, /no coverage \(0 files checked, 1 gitignored path skipped\)/u);
  const nestedFile = await run([join("lib", "nested", "deep.ts")], repo);
  assert.equal(nestedFile.status, 1, nestedFile.stdout);
  assert.match(nestedFile.stdout, /deep\.ts:1:22/u);
});

check("--json on a clean file is an empty array", async () => {
  const result = await run(["clean.ts", "--json"]);
  assert.deepEqual(JSON.parse(result.stdout), []);
  assert.equal(result.status, 0);
});

check("an unknown option fails the scan rather than being ignored", async () => {
  // Exit 2, not 1: warning and carrying on meant a run that skipped what it was
  // asked to look at could still report on everything else and exit 0.
  const result = await run(["slop.ts", "-v"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option -v/u);
  assert.doesNotMatch(result.stderr, /cannot read/u);
});

check("--help prints usage", async () => {
  const result = await run(["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node <skill-directory>\/scripts\/check\.mjs \[options\] \[paths\.\.\.\]/u);
  assert.match(result.stdout, /-h, --help/u);
  assert.match(result.stdout, /Replace findings with a rule tally; keep the run summary/u);
  assert.doesNotMatch(result.stdout, /unknown option/u);
});

check("-h prints usage", async () => {
  const result = await run(["-h"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Scan only lines added since/u);
});

check("--help can be requested with a target and still prints usage", async () => {
  const result = await run(["--help", "slop.ts"]);
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stderr, /unknown option/u);
  assert.match(result.stdout, /Usage: node/u);
  assert.doesNotMatch(result.stdout, /slop\.ts/u);
});

check("--help does not hide an unknown option", async () => {
  const result = await run(["--jsoon", "--help"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option --jsoon/u);
  assert.doesNotMatch(result.stdout, /Usage:/u);
});

check("-- keeps --help as a literal path", async () => {
  const result = await run(["--", "--help"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read --help/u);
  assert.doesNotMatch(result.stdout, /Usage:/u);
});

check("-- lets a dash-leading filename be scanned", async () => {
  // Without an end-of-options marker this name was unreachable: it read as an
  // option, went unscanned, and the run exited 0 — clean for a file nobody read.
  const result = await run(["--", "-dash.ts"]);
  assert.equal(result.status, 1);
  // Column 14 is the `any` itself. The rule used to report at the delimiter
  // in front of it, which is where the position list was matching.
  assert.match(result.stdout, /-dash\.ts:1:14 no-any/u);
  // That one file and no other: with `--` stripped as an option the target list
  // fell back to ".", which scanned the whole tree and found it by accident.
  assert.match(result.stdout, /1 finding in 1 file/u);
});

check("-- keeps options before it and paths after it apart", async () => {
  const result = await run(["--json", "--", "-dash.ts"]);
  const findings = JSON.parse(result.stdout);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, "no-any");
});

check("a file outside cwd keeps its absolute path", async () => {
  const result = await run([join(root, "slop.ts")], "/");
  // Compared, not matched: a Windows path interpolated into a `u`-flagged
  // pattern is a SyntaxError (`\U` is not an escape), so the regex spelling
  // failed before it could assert anything.
  const reported = `${join(root, "slop.ts")}:1:22 `;
  assert.ok(
    result.stdout.split("\n").some((line) => line.trimStart().startsWith(reported)),
    result.stdout,
  );
});

check("--since keeps only findings on lines the diff added", async () => {
  const repo = join(root, "repo");
  mkdirSync(repo, { recursive: true });
  // -c commit.gpgsign=false: a developer who signs every commit by default has
  // no key in this scratch repo, and the commit below would fail, not skip.
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "app.ts"), "const first = payload as User;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since (git unavailable)");
    return;
  }

  const full = await run(["app.ts"], repo);
  assert.equal(full.status, 1, "the committed assertion is still a finding on a full scan");

  const unchanged = await run(["--since=HEAD"], repo);
  assert.equal(unchanged.status, 0, unchanged.stdout);

  writeFileSync(join(repo, "app.ts"), "const first = payload as User;\nconst copy = JSON.parse(JSON.stringify(first));\n");
  const since = await run(["--since=HEAD"], repo);
  assert.equal(since.status, 1);
  assert.match(since.stdout, /no-json-clone/u);
  assert.doesNotMatch(since.stdout, /type assertion review/u, "pre-existing findings stay out of scope");
});

check("--since preserves source coverage across Git presentation settings", async () => {
  await Promise.all(["nul", "external", "textconv", "relative", "assertion", "angle"].map(async (mode) => {
    const repo = join(root, `source-coverage-${mode}`);
    mkdirSync(join(repo, "src"), { recursive: true });
    const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    const file = join(repo, "src", "app.ts");
    const assertion = mode === "assertion" || mode === "angle";
    const before = assertion ? (mode === "angle" ? "const value = <{\n id: string;\n}>payload;\n" : "const value = payload as {\n id: string;\n};\n") : `${mode === "nul" ? "// embedded \0 byte\n" : ""}export const stable = 1;\n`;
    writeFileSync(file, before);
    if (mode === "textconv") writeFileSync(join(repo, ".gitattributes"), "*.ts diff=hide\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
    if (mode === "external" || mode === "textconv") {
      const driver = join(repo, "hide.cjs");
      writeFileSync(driver, 'process.stdout.write("identical\\n");\n');
      await git("config", mode === "external" ? "diff.external" : "diff.hide.textconv", `"${process.execPath}" "${driver}"`);
    }
    if (mode === "relative") await git("config", "diff.relative", "true");
    writeFileSync(file, assertion ? before.replace("string", "number") : `${before}const added: any = 2;\n`);
    const result = await run(["--since=HEAD", "--json", "app.ts"], join(repo, "src"));
    assert.equal(result.status, 1, `${mode}: ${result.stderr || result.stdout}`);
    const findings = JSON.parse(result.stdout);
    assert.equal(findings.length, 1, mode);
    assert.equal(findings[0].rule, assertion ? "require-safety-comment-for-type-assertion" : "no-any", mode);
    if (assertion) assert.equal(findings[0].endLine, 3);
  }));
});

check("--since fails if source or changed-line scope changes during scanning", async () => {
  if (process.platform === "win32") return;
  const repo = join(root, "concurrent-scope");
  const shim = join(repo, "shim");
  mkdirSync(shim, { recursive: true });
  const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  await git("init", "-q");
  await git("config", "user.email", "test@example.com");
  await git("config", "user.name", "test");
  const file = join(repo, "app.ts");
  writeFileSync(file, "export const stable = 1;\n");
  await git("add", "app.ts");
  await git("commit", "-qm", "base");
  const realGit = (await execFileAsync("which", ["git"], { encoding: "utf8" })).stdout.trim();
  const counter = join(repo, ".git", "diff-count");
  writeFileSync(join(shim, "git"), `#!/usr/bin/env node
const args = process.argv.slice(2);
const result = require("node:child_process").spawnSync(${JSON.stringify(realGit)}, args, { stdio: "inherit" });
if (args.includes("-U0")) {
  const fs = require("node:fs");
  const count = Number(fs.readFileSync(${JSON.stringify(counter)}, "utf8")) + 1;
  fs.writeFileSync(${JSON.stringify(counter)}, String(count));
  if (count === Number(process.env.SLOP_TEST_DIFF)) fs.writeFileSync(${JSON.stringify(file)}, count === 1 ? "export const stable = 2;\\nconst added: any = 2;\\n" : "export const stable = 3;\\n");
}
process.exit(result.status ?? 2);
`);
  chmodSync(join(shim, "git"), 0o755);
  for (const timing of [1, 2]) {
    writeFileSync(counter, "0");
    writeFileSync(file, "export const stable = 2;\n");
    const result = await spawnAsync(process.execPath, [CHECKER, "--since=HEAD", "app.ts"], {
      cwd: repo, encoding: "utf8", env: { ...process.env, PATH: `${shim}:${process.env.PATH}`, SLOP_TEST_DIFF: String(timing) },
    });
    assert.equal(result.status, 2, result.stderr || result.stdout);
    assert.match(result.stderr, timing === 1 ? /changed-line scope changed during scan/u : /source changed during scan/u);
    assert.doesNotMatch(result.stdout, /clean/u);
  }
});

// The tally is part of the same report `--since` scopes to the diff. Counting
// every ignore in a file one of whose lines changed reported "1 suppressed" for
// an untouched ignore somebody else wrote, which reads as this change having
// silenced something.
check("--since counts only suppressions on lines the diff added", async () => {
  const repo = join(root, "since-suppressed");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const ignored =
    "// slop-check-ignore require-safety-comment-for-type-assertion -- parsed by the schema above\n"
    + "const first = payload as User;\n";
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "app.ts"), ignored);
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since suppression scope (git unavailable)");
    return;
  }

  assert.match((await run(["app.ts"], repo)).stdout, /1 suppressed/u, "a full scan still counts it");

  writeFileSync(join(repo, "app.ts"), `${ignored}export const added = 1;\n`);
  const since = await run(["--since=HEAD"], repo);
  assert.equal(since.status, 0, since.stdout);
  assert.doesNotMatch(since.stdout, /suppressed/u, "the untouched ignore is out of scope");
});

check("implicit diff discovery matches the directory scan while explicit paths still opt in", async () => {
  const repo = mkdtempSync(join(root, "discovery-"));
  const git = (...args) => execFileAsync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo });
  for (const dir of ["..drafts", "dist"]) mkdirSync(join(repo, dir));
  const files = ["..drafts/edited.ts", "app.ts", "dist/bundle.ts"];
  for (const file of files) writeFileSync(join(repo, file), "const value = 1;\n");
  await git("init", "-q");
  await git("add", ".");
  await git("commit", "-qm", "base");
  for (const file of [...files, "dist/new.ts"]) writeFileSync(join(repo, file), SLOP);
  const names = async (args, cwd = repo) => {
    const result = await run(["--since=HEAD", "--json", ...args], cwd);
    assert.equal(result.status, 1, result.stderr || result.stdout);
    return JSON.parse(result.stdout).map(finding => basename(finding.path)).sort();
  };
  for (const args of [[], ["."]]) assert.deepEqual(await names(args), ["app.ts", "edited.ts"]);
  assert.deepEqual(await names(["dist"]), ["bundle.ts", "new.ts"]);
  assert.deepEqual(await names(["dist/new.ts"]), ["new.ts"]);
  assert.deepEqual(await names([], join(repo, "dist")), ["bundle.ts", "new.ts"]);
  try {
    symlinkSync("dist", join(repo, "alias"), "dir");
  } catch {
    return;
  }
  for (const args of [[], ["."]]) assert.deepEqual(await names(args), ["app.ts", "edited.ts"]);
  assert.deepEqual(await names(["alias"]), ["bundle.ts", "new.ts"]);
});

check("--since with no paths stays under the current directory", async () => {
  // The changed-file map comes from the repository ROOT, so a run in packages/a
  // was handing back findings from a changed packages/b — work outside the
  // subtree the caller asked about.
  const repo = join(root, "subdir-repo");
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    mkdirSync(join(repo, "packages", "a"), { recursive: true });
    mkdirSync(join(repo, "packages", "b"), { recursive: true });
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "packages", "a", "a.ts"), "export const x = 1;\n");
    writeFileSync(join(repo, "packages", "b", "b.ts"), "export const y = 1;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
    writeFileSync(join(repo, "packages", "a", "a.ts"), "export const x: any = 1;\n");
    writeFileSync(join(repo, "packages", "b", "b.ts"), "export const y: any = 1;\n");
    await git("add", "-A");
    await git("commit", "-qm", "change");
  } catch {
    console.log("skip --since subdirectory scope (git unavailable)");
    return;
  }

  const fromSubdir = await run(["--since=HEAD~1", "--json"], join(repo, "packages", "a"));
  const scoped = JSON.parse(fromSubdir.stdout);
  assert.equal(scoped.length, 1, fromSubdir.stdout);
  assert.match(scoped[0].path, /a\.ts$/u);

  const fromRoot = JSON.parse((await run(["--since=HEAD~1", "--json"], repo)).stdout);
  assert.equal(fromRoot.length, 2);
});

check("--since survives a filename git has to quote or pad", async () => {
  const repo = join(root, "spaced");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "seed.ts"), "const ok = 1;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since quoting (git unavailable)");
    return;
  }
  writeFileSync(join(repo, "my file.ts"), "const user = payload as User;\n");
  await git("add", "-A");
  await git("config", "diff.mnemonicprefix", "true");
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /my file\.ts:1:22 type assertion review/u);
  assert.doesNotMatch(result.stderr, /cannot read/u);
});

check("--since sees a brand-new file git has never tracked", async () => {
  const repo = join(root, "untracked-new");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "seed.ts"), "const ok = 1;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since untracked (git unavailable)");
    return;
  }
  // The documented pre-commit command is `--since=HEAD`, and a new file is the
  // likeliest place for fresh slop; git diff never mentions it.
  writeFileSync(join(repo, "brand-new.ts"), SLOP);
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /brand-new\.ts:1:22 type assertion review/u);
});

check("--since ignores untracked names it would never lint", async () => {
  const repo = join(root, "untracked-noise");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "seed.ts"), "const ok = 1;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since untracked noise (git unavailable)");
    return;
  }
  try {
    symlinkSync(join(repo, "build", "logo.png"), join(repo, "logo.png"));
  } catch {
    console.log("skip --since untracked noise (symlinks unavailable)");
    return;
  }
  mkdirSync(join(repo, "vendored"), { recursive: true });
  await execFileAsync("git", ["init", "-q"], { cwd: join(repo, "vendored") });
  writeFileSync(join(repo, "vendored", "lib.ts"), SLOP);
  // A repo that never ignored node_modules must not hand --since its vendor tree.
  mkdirSync(join(repo, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(repo, "node_modules", "pkg", "index.ts"), SLOP);
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /no coverage \(0 files checked\)/u);
});

check("--since does not read added content as a diff header", async () => {
  const repo = join(root, "plus-content");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "a.ts"), "let x = 0;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since content header (git unavailable)");
    return;
  }
  writeFileSync(join(repo, "a.ts"), `let x = 0;\n++ x;\n${SLOP}`);
  await git("add", "-A");
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.doesNotMatch(result.stderr, /cannot read/u);
  assert.match(result.stdout, /a\.ts:3:22 type assertion review/u);
});

check("--since does not read a removed/added line pair as a file header", async () => {
  const repo = join(root, "minus-header");
  mkdirSync(repo, { recursive: true });
  const git = (...args) =>
    execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const content = "const patch = `\n-- a/decoy.ts\n`;\n\n";
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "a.ts"), content + "const value = 0;\n");
    writeFileSync(join(repo, "decoy.ts"), "\n".repeat(4) + SLOP);
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since minus header (git unavailable)");
    return;
  }
  writeFileSync(join(repo, "a.ts"), content.replace("-- a/decoy.ts", "++ b/decoy.ts") + SLOP);
  await git("add", "-A");
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.doesNotMatch(result.stderr, /cannot read/u);
  assert.match(result.stdout, /a\.ts:5:22 type assertion review/u);
  assert.doesNotMatch(result.stdout, /decoy\.ts:/u);
});

check("one file reached by two paths is linted once", async () => {
  // Deduplication keys on filesystem identity, not on a case-folded path: two
  // distinct files on a case-sensitive volume must both be scanned, and two
  // names for one file must not be.
  const dir = join(root, "identity");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "real.ts"), SLOP);
  try {
    symlinkSync(join(dir, "real.ts"), join(dir, "alias.ts"), "file");
  } catch {
    console.log("skip identity dedupe (symlinks unavailable)");
    return;
  }
  const result = await run([join(dir, "real.ts"), join(dir, "alias.ts")]);
  assert.match(result.stdout, /1 finding in 1 file/u, result.stdout);
});

check("--since treats a dash-leading ref as a ref, not an option", async () => {
  const repo = mkdtempSync(join(tmpdir(), "slop-dash-ref-"));
  try {
    await execFileAsync("git", ["init", "-q"], { cwd: repo });
    const result = await run(["--since=--no-patch"], repo);
    assert.equal(result.status, 2, `${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /cannot diff against --no-patch/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

check("--since reports a bad ref instead of passing silently", async () => {
  const repo = mkdtempSync(join(tmpdir(), "slop-bad-ref-"));
  try {
    await execFileAsync("git", ["init", "-q"], { cwd: repo });
    const result = await run(["--since=no-such-ref"], repo);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /cannot diff against no-such-ref/u);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

check("runs when invoked through a symlinked path", async () => {
  const link = join(root, "checker-link.mjs");
  try {
    symlinkSync(CHECKER, link, "file");
  } catch {
    console.log("skip symlink invocation (symlinks unavailable)");
    return;
  }
  const result = await spawnAsync(process.execPath, [link, "slop.ts"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 1, `silent no-op through a symlink: ${JSON.stringify(result.stdout)}`);
  assert.match(result.stdout, /type assertion review/u);
});

check("a symlink loop terminates instead of hanging", async () => {
  const loop = join(root, "loop");
  mkdirSync(loop, { recursive: true });
  writeFileSync(join(loop, "slop.ts"), SLOP);
  try {
    symlinkSync(loop, join(loop, "self"), "dir");
  } catch {
    console.log("skip symlink loop (symlinks unavailable)");
    return;
  }
  const result = await spawnAsync(process.execPath, [CHECKER, loop], { cwd: root, encoding: "utf8", timeout: 20_000 });
  assert.notEqual(result.signal, "SIGTERM");
  // 1, not 2: the tree is readable, so the loop must not be reported as a
  // failed scan, and the one file in it must be counted once.
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.doesNotMatch(result.stderr, /cannot read/u);
  assert.match(result.stdout, /1 file checked|1 finding in 1 file/u);
});

// A declaration file is skipped whatever its module format. `.d.ts` was and
// `.d.mts`/`.d.cts` were not, so whether a hand-written `any` in a declaration
// was reported came down to the module format of the file it lived in.
check("declaration files are skipped in every module format", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slop-decl-"));
  for (const name of ["types.d.ts", "types.d.mts", "types.d.cts"]) {
    writeFileSync(join(dir, name), "export type External = any;\n");
  }
  writeFileSync(join(dir, "real.ts"), "export const a = 1;\n");
  const result = await run([dir]);
  assert.match(result.stdout, /clean \(1 file checked\)/u);
  assert.equal(result.status, 0);
  rmSync(dir, { recursive: true, force: true });
});

// A failed scan must not print a clean bill of health on stdout. Exit 2 and a
// stderr line already said so; the summary a human reads said "clean".
check("a failed scan does not print a clean summary", async () => {
  const result = await run(["definitely-not-here.ts"]);
  assert.equal(result.status, 2);
  assert.doesNotMatch(result.stdout, /clean/u);
  assert.match(result.stdout, /scan incomplete \(1 path unreadable/u);
});

// `--since` keys changes by their path under the repository root, so an
// explicit target that is a symlink to a tracked directory looked up the alias
// spelling, found nothing, and reported clean.
check("--since follows a symlinked target to the changed files", async () => {
  const repo = mkdtempSync(join(tmpdir(), "slop-since-symlink-"));
  const git = (...args) => spawnAsync("git", args, { cwd: repo });
  mkdirSync(join(repo, "real"), { recursive: true });
  await git("init", "-q", ".");
  await git("config", "user.email", "t@t");
  await git("config", "user.name", "t");
  writeFileSync(join(repo, "real", "a.ts"), "export const a = 1;\n");
  try {
    symlinkSync("real", join(repo, "alias"));
  } catch {
    console.log("skip --since symlinked target (symlinks unavailable)");
    return;
  }
  await git("add", "-A");
  await git("commit", "-qm", "base");
  writeFileSync(join(repo, "real", "a.ts"), "export const a = 1;\nconst bad: any = 2;\n");

  const viaReal = await run(["--since=HEAD", "real"], repo);
  const viaAlias = await run(["--since=HEAD", "alias"], repo);
  assert.match(viaReal.stdout, /no-any/u);
  assert.match(viaAlias.stdout, /no-any/u);
  assert.equal(viaAlias.status, viaReal.status);
  rmSync(repo, { recursive: true, force: true });
});


// `--since` skips most of what it collects, so the summary has to count the
// files that actually reached the linter. One changed file beside one unchanged
// one reported "clean (2 files checked)" -- overstating coverage is the same
// class of lie as reporting a failed scan as clean.
check("--since counts only the files it linted, not the files it collected", async () => {
  const repo = mkdtempSync(join(tmpdir(), "slop-since-count-"));
  const git = (...args) => spawnAsync("git", args, { cwd: repo });
  mkdirSync(join(repo, "src"), { recursive: true });
  await git("init", "-q", ".");
  await git("config", "user.email", "t@t");
  await git("config", "user.name", "t");
  writeFileSync(join(repo, "src", "changed.ts"), "export const a = 1;\n");
  writeFileSync(join(repo, "src", "unchanged.ts"), "export const b = 2;\n");
  writeFileSync(join(repo, "src", "generated.ts"), SLOP.padEnd(1_000_001));
  await git("add", "-A");
  await git("commit", "-qm", "base");
  writeFileSync(join(repo, "src", "changed.ts"), "export const a = 1;\nexport const c = 3;\n");

  assert.match((await run(["--since=HEAD", "src"], repo)).stdout, /clean \(1 file checked\)/u);
  assert.match((await run(["src"], repo)).stdout, /no findings \(2 files checked, skipped 1 file over 1000000 bytes\)/u);

  await git("add", "-A");
  await git("commit", "-qm", "settle");
  const none = await run(["--since=HEAD", "src"], repo);
  assert.match(none.stdout, /no coverage \(0 files checked\)/u);
  assert.equal(none.status, 0);
  rmSync(repo, { recursive: true, force: true });
});

check("the final scan handles deletions, shell edits, and untracked names safely", async () => {
  const repo = mkdtempSync(join(tmpdir(), "slop-final-"));
  const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  try {
    await git("init", "-q", ".");
    await git("config", "user.email", "t@t");
    await git("config", "user.name", "t");
    writeFileSync(join(repo, "keep.ts"), "export const a = 1;\n");
    writeFileSync(join(repo, "gone.ts"), "export const b = 2;\n");
    await git("add", "-A");
    await git("commit", "-qm", "base");
    rmSync(join(repo, "gone.ts"));
    const deletionOnly = await run(["--since=HEAD"], repo);
    assert.equal(deletionOnly.status, 0, deletionOnly.stderr);
    assert.match(deletionOnly.stdout, /0 files checked/u);
    writeFileSync(join(repo, "keep.ts"), `export const a = 1;\n${SLOP}`);
    writeFileSync(join(repo, "new file.ts"), SLOP);
    writeFileSync(join(repo, "-dash.ts"), SLOP);
    const result = await run(["--since=HEAD", "--json"], repo);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).map(x => basename(x.path)).sort(), ["-dash.ts", "keep.ts", "new file.ts"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

check("--disable turns a rule off for the run", async () => {
  const result = await run(["--disable=require-safety-comment-for-type-assertion", "disable-me.ts"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean \(1 file checked, 1 suppressed\)/u);
});

check("--disable takes a comma-separated list", async () => {
  write("two-rules.ts", "const copy = JSON.parse(JSON.stringify(payload as User));\n");
  const result = await run(["--disable=no-json-clone,require-safety-comment-for-type-assertion", "two-rules.ts"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /2 suppressed/u);
});

// A warning and a run, not exit 2: a misspelled id leaves the rule ON, so the
// scan is stricter than asked for. Saying nothing is what would read as "off".
check("--disable warns about an id that is not a rule", async () => {
  const result = await run(["--disable=no-such-rule", "disable-me.ts"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not a rule id/u);
  assert.match(result.stdout, /1 finding in 1 file/u);
});

check("an ignore comment silences the rule it names", async () => {
  const result = await run(["ignored.ts"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean \(1 file checked, 1 suppressed\)/u);
});

check("an ignore with no reason is reported instead of applied", async () => {
  write("unjustified.ts", `// slop-check-ignore require-safety-comment-for-type-assertion\n${SLOP}`);
  const result = await run(["unjustified.ts"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /unjustified\.ts:1:1 no-unjustified-ignore/u);
  assert.match(result.stdout, /2 findings in 1 file/u);
});

// The count is a scan property, not a finding: consumers parse a bare array.
check("--json stays a bare array when findings are suppressed", async () => {
  const result = await run(["--json", "ignored.ts"]);
  assert.deepEqual(JSON.parse(result.stdout), []);
});

check("--explain prints one rule's explanation and exits 0", async () => {
  const result = await run(["--explain=no-json-clone"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /no-json-clone/u);
  assert.match(result.stdout, /structuredClone/u, "names the replacement");
  assert.match(result.stdout, /THROWS on functions/u, "names where the replacement diverges");
  assert.doesNotMatch(result.stdout, /clean|finding/u, "no scan runs");
});

check("assertion findings request evidence without adding comments", async () => {
  write("assertions.ts", "const a = input as User;\nconst b = input as {\n  id: string;\n};\nconst c = <User>input;\n");
  const result = await run(["--json", "assertions.ts"]);
  assert.equal(result.status, 1);
  const findings = JSON.parse(result.stdout).filter(f => f.rule === "require-safety-comment-for-type-assertion");
  assert.equal(findings.length, 3);
  for (const finding of findings) {
    assert.match(finding.message, /checked invariant.*final response/u);
    assert.doesNotMatch(finding.message, /immediately before|SAFETY:/u);
  }
});

check("empty-catch findings put justification in the response", async () => {
  write("swallow.ts", "try { save(); } catch {}\n");
  const result = await run(["--json", "swallow.ts"]);
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).find(f => f.rule === "no-empty-catch").message, /final response/u);
});

check("malformed-ignore findings never recommend replacement comments", async () => {
  for (const [name, source] of [
    ["missing-reason", "// slop-check-ignore no-any\nconst parsed: any = input;\n"],
    ["missing-rule", "// slop-check-ignore -- parsed at the boundary\n"],
    ["unknown-rule", "// slop-check-ignore no-such-rule -- parsed at the boundary\n"],
    ["late-file-ignore", `${"\n".repeat(10)}// slop-check-ignore-file no-any -- parsed at the boundary\nconst parsed: any = input;\n`],
  ]) {
    const file = write(`${name}.ts`, source);
    for (const args of [[file], ["--json", file]]) {
      const result = await run(args);
      assert.equal(result.status, 1);
      const message = args.length === 1 ? result.stdout : JSON.parse(result.stdout).find(f => f.rule === "no-unjustified-ignore").message;
      assert.match(message, /suppresses nothing/u);
      assert.match(message, /final response/u);
      assert.doesNotMatch(message, /Write `slop-check-ignore|<why the rule is wrong here>/u);
    }
  }
});

check("comment findings move useful rationale to the response", async () => {
  for (const [rule, source] of [
    ["no-narration-comments", "// First, write the journal so crash recovery can replay an interrupted update.\nwriteJournal();\napplyUpdate();\n"],
    ["no-change-note-comments", "// As discussed in ADR-17, retry only idempotent requests\nretry(request);\n"],
    ["no-obvious-doc-comments", "/** Constructor */\nclass AuthClient {}\n"],
    ["no-unjustified-suppression", "// @ts-expect-error\nconnect(options);\n"],
  ]) {
    const file = write(`${rule}.ts`, source);
    const result = await run(["--json", file]);
    assert.equal(result.status, 1);
    const finding = JSON.parse(result.stdout).find(f => f.rule === rule);
    assert.match(finding.message, /final response/u);
    assert.doesNotMatch(finding.message, /retain reasons|retain enduring design rationale|Say why the code exists|on the same line/u);
  }
});

for (const rule of ["require-safety-comment-for-type-assertion", "no-empty-catch", "no-unjustified-ignore", "no-unjustified-suppression"])
  check(`${rule} explanation never asks for a new justification comment`, async () => {
    const result = await run([`--explain=${rule}`]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /final response/u);
    assert.doesNotMatch(result.stdout, /needs a comment|comment is the difference|SAFETY comment is valid|slop-check-ignore no-any --/u);
  });

check("--explain reports a mechanical tier for a mechanical rule", async () => {
  const result = await run(["--explain=no-double-negation-condition"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /fix \(mechanical/u);
});

check("--explain names a misspelled rule and exits 2", async () => {
  const result = await run(["--explain=no-json-clon"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /not a rule id/u);
  assert.match(result.stderr, /no-json-clone/u, "the id list suggests the intended rule");
});

check("--explain rejects repeated values before printing an explanation", async () => {
  for (const id of ["no-any", "no-such-rule", ""]) {
    const result = await run(["--explain=no-any", `--explain=${id}`]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /only once/u);
  }
});

check("help does not hide invalid explanation values", async () => {
  await Promise.all(["--help", "-h"].flatMap((help) => [
    ...["no-such-rule", "", "constructor"].flatMap((id) =>
      [[help, `--explain=${id}`], [`--explain=${id}`, help]].map(async (args) => {
        const result = await run(args);
        assert.equal(result.status, 2);
        assert.equal(result.stdout, "");
        assert.match(result.stderr, /not a rule id/u);
      })),
    (async () => {
      const result = await run([help, "--explain=no-any"]);
      assert.equal(result.status, 0);
      assert.match(result.stdout, /Usage:/u);
    })(),
  ]));
});

check("heuristic documentation rules stay review-only in explanations", async () => {
  for (const id of ["no-emoji", "no-obvious-doc-comments", "no-narration-comments", "no-change-note-comments"]) {
    const result = await run([`--explain=${id}`]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /review \(heuristic/u);
  }
});

check("--explain ignores paths and runs no scan", async () => {
  const result = await run(["--explain=no-any", "slop.ts"]);
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout, /slop\.ts/u);
  assert.doesNotMatch(result.stdout, /1 finding/u);
});

check("--explain preserves durable contracts and sanitizing boundaries", async () => {
  for (const [id, contract] of [
    ["no-change-note-comments", /retain.*ADR/iu],
    ["no-backcompat-comments", /persisted.*protocol/iu],
    ["no-let-if-else-assign", /retain.*annotation/iu],
    ["no-message-only-rethrow", /approved public error.*without.*cause/iu],
  ]) {
    const result = await run([`--explain=${id}`]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, contract);
  }
});

check("--explain with no value is an unknown option", async () => {
  const result = await run(["--explain"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option/u);
});

check("--explain indents every example line", async () => {
  const result = await run(["--explain=no-json-clone"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /\n    const state = .*\n    const copy =/u);
});

check("--explain rejects empty and inherited object keys", async () => {
  for (const id of ["", "constructor", "__proto__", "toString"]) {
    const result = await run([`--explain=${id}`]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /not a rule id/u);
  }
});

check("--explain does not hide an unknown option", async () => {
  const result = await run(["--explain=no-any", "--jsoon"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option/u);
});

check("-- keeps explain-shaped arguments as paths", async () => {
  const result = await run(["--", "--explain=no-any"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read --explain=no-any/u);
});

check("--explain bypasses scan options and missing paths", async () => {
  const result = await run(["--explain=no-any", "--since=missing-ref", "--summary", "--json", "missing.ts"]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /Why it fires:/u);
});

check("usage lists --explain", async () => {
  const result = await run(["--help"]);
  assert.match(result.stdout, /--explain=<rule>/u);
});

check("array performance findings are advisory, serialized, and individually configurable", async () => {
  write("array-performance.js", [
    "const result = [1, 2].reduce((acc, value) => acc.concat(value), []);",
    "const doubled = [1, 2].filter(value => value > 0).map(value => value * 2);",
    "",
  ].join("\n"));
  const result = await run(["--json", "array-performance.js"]);
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).map(({ rule, severity, line }) => ({ rule, severity, line })), [
    { rule: "no-reduce-accumulator-copy", severity: "review", line: 1 },
    { rule: "no-array-filter-map", severity: "review", line: 2 },
  ]);
  const filtered = await run(["--json", "--disable=no-array-filter-map", "array-performance.js"]);
  assert.equal(filtered.status, 1, filtered.stderr);
  assert.deepEqual(JSON.parse(filtered.stdout).map(finding => finding.rule), ["no-reduce-accumulator-copy"]);
  const disabled = await run(["--disable=no-array-filter-map,no-reduce-accumulator-copy", "array-performance.js"]);
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.match(disabled.stdout, /2 suppressed/u);
});

check("--since sees changed multiline array operations without reporting untouched copies", async () => {
  const repo = join(root, "array-diff");
  mkdirSync(repo);
  const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const reducer = [
    "const legacy = [1].reduce((acc, value) => [...acc, value], []);",
    "const result = [1, 2].reduce((acc, value) => {",
    "  return acc;",
    "}, []);",
    "",
  ].join("\n");
  const pipeline = "const doubled = [1, 2]\n  .filter(value => value > 0);\n";
  await git("init", "-q");
  await git("config", "user.email", "test@example.com");
  await git("config", "user.name", "test");
  writeFileSync(join(repo, "reduce.js"), reducer);
  writeFileSync(join(repo, "pipeline.js"), pipeline);
  await git("add", "-A");
  await git("commit", "-qm", "base");
  writeFileSync(join(repo, "reduce.js"), reducer.replace("return acc;", "return [...acc, value];"));
  writeFileSync(join(repo, "pipeline.js"), pipeline.replace(";", "\n  .map(value => value * 2);"));
  const result = await run(["--since=HEAD", "--json"], repo);
  assert.equal(result.status, 1, result.stderr);
  const findings = JSON.parse(result.stdout);
  assert.deepEqual(findings.map(finding => finding.rule).sort(), ["no-array-filter-map", "no-reduce-accumulator-copy"]);
  const copy = findings.find(finding => finding.rule === "no-reduce-accumulator-copy");
  assert.ok(copy.line > 1 && copy.line <= 3 && (copy.endLine || copy.line) >= 3,
    "the changed reducer body is reported instead of the unchanged legacy copy");
});

check("--since includes receiver-only and reducer-initial-only multiline changes", async () => {
  const repo = join(root, "array-span-diff");
  mkdirSync(repo);
  const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const pipeline = (receiver) => [
    "const customCollection = getCollection();",
    `const result = ${receiver}`,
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
  const reducer = (initial) => [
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
    `  ${initial},`,
    ");",
    "const preexisting = Reflect.get(source, key);",
    "",
  ].join("\n");
  await git("init", "-q");
  await git("config", "user.email", "test@example.com");
  await git("config", "user.name", "test");
  writeFileSync(join(repo, "pipeline.js"), pipeline("customCollection"));
  writeFileSync(join(repo, "reducer.js"), reducer("customCollection"));
  await git("add", "-A");
  await git("commit", "-qm", "base");
  const baselineRules = JSON.parse((await run(["--json"], repo)).stdout).filter(({ rule }) =>
    ["no-array-filter-map", "no-reduce-accumulator-copy"].includes(rule));
  assert.deepEqual(baselineRules, [], "customCollection does not establish an array finding before the edit");
  writeFileSync(join(repo, "pipeline.js"), pipeline("[]"));
  writeFileSync(join(repo, "reducer.js"), reducer("[]"));

  const result = await run(["--since=HEAD", "--json"], repo);
  assert.equal(result.status, 1, result.stderr);
  const findings = JSON.parse(result.stdout);
  assert.deepEqual(findings.map(({ rule }) => rule).sort(), [
    "no-array-filter-map",
    "no-reduce-accumulator-copy",
  ]);
  const pipelineFinding = findings.find(({ rule }) => rule === "no-array-filter-map");
  const reducerFinding = findings.find(({ rule }) => rule === "no-reduce-accumulator-copy");
  assert.ok(pipelineFinding.startLine <= 2 && pipelineFinding.endLine >= 9,
    "filter/map span includes its changed receiver");
  assert.ok(reducerFinding.startLine <= 12 && reducerFinding.endLine >= 12,
    "reducer span includes its changed initial value");
});

check("multiline array suppressions honor evidence starts and keep later operations visible", async () => {
  const file = write("array-suppressions.js", [
    "const users = [];",
    "// slop-check-ignore no-array-filter-map -- preserve callback order",
    "const receiverSuppressed = users",
    "  .filter(active)",
    "  .map(normalize);",
    "const anchorSuppressed = users",
    "  // slop-check-ignore no-array-filter-map -- preserve callback order",
    "  .filter(active)",
    "  .map(email);",
    "const reducerItems = [1, 2];",
    "// slop-check-ignore no-reduce-accumulator-copy -- preserve callback behavior",
    "const reducerSuppressed = reducerItems.reduce(",
    "  (acc, item) => {",
    "    return [...acc, item];",
    "  },",
    "  [],",
    ");",
    "const bodySuppressed = [1, 2].reduce(",
    "  (acc, item) => {",
    "    // slop-check-ignore no-reduce-accumulator-copy -- preserve callback behavior",
    "    return [...acc, item];",
    "  },",
    "  [],",
    ");",
    "const nextPipeline = users",
    "  .filter(active)",
    "  .map(email);",
    "const nextReducer = [1, 2].reduce(",
    "  (acc, item) => {",
    "    return [...acc, item];",
    "  },",
    "  [],",
    ");",
    "",
  ].join("\n"));
  const json = await run(["--json", file]);
  assert.equal(json.status, 1, json.stderr);
  const findings = JSON.parse(json.stdout);
  assert.deepEqual(findings.map(({ rule, line }) => [rule, line]), [
    ["no-array-filter-map", 26],
    ["no-reduce-accumulator-copy", 30],
  ], "only unrelated later operations remain reported");

  const summary = await run([file]);
  assert.equal(summary.status, 1, summary.stdout);
  assert.match(summary.stdout, /2 findings? in 1 file, 4 suppressed/u);
});

check("--since counts only a changed multiline expression's suppression", async () => {
  const repo = join(root, "array-suppression-diff");
  mkdirSync(repo);
  const git = (...args) => execFileAsync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const source = (mapName) => [
    "const users = [];",
    "const existing = users",
    "  // slop-check-ignore no-array-filter-map -- preserve callback order",
    "  .filter(active)",
    "  .map(email);",
    "// slop-check-ignore no-array-filter-map -- preserve callback order",
    "const changed = users",
    "  .filter(active)",
    `  .map(${mapName});`,
    "",
  ].join("\n");
  try {
    await git("init", "-q");
    await git("config", "user.email", "test@example.com");
    await git("config", "user.name", "test");
    writeFileSync(join(repo, "pipeline.js"), source("email"));
    await git("add", "-A");
    await git("commit", "-qm", "base");
  } catch {
    console.log("skip --since multiline suppression scope (git unavailable)");
    return;
  }
  writeFileSync(join(repo, "pipeline.js"), source("normalize"));
  const result = await run(["--since=HEAD"], repo);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /clean \(1 file checked, 1 suppressed\)/u);
  assert.doesNotMatch(result.stdout, /2 suppressed/u, "the untouched operation is outside the changed expression");
});

let failures = 0;
try {
  const requestedWorkers = Number(process.env.LAZY_TEST_WORKERS);
  const cpuBudget = Number.isInteger(requestedWorkers) && requestedWorkers > 0
    ? requestedWorkers
    : (typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length) || 1;
  const workers = Math.max(1, Math.min(checks.length, cpuBudget));
  const results = new Array(checks.length);
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < checks.length) {
      const index = next++;
      const item = checks[index];
      try {
        await item.fn();
        results[index] = { ok: true, description: item.description };
      } catch (error) {
        results[index] = { ok: false, description: item.description, error };
      }
    }
  }));
  for (const result of results) {
    if (result.ok) {
      console.log(`ok   ${result.description}`);
    } else {
      failures += 1;
      console.error(`FAIL ${result.description}: ${result.error.message}`);
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
  rmSync(modernRoot, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}

console.log("\nall slop-check CLI tests passed");
