#!/usr/bin/env node
import { spawn } from "node:child_process";
import os from "node:os";

const serialSuites = [
  ["skills/slop-check/scripts/check.test.mjs"],
];

const parallelSuites = [
  ["tests/hooks.test.mjs"],
  ["tests/benchmarks.test.mjs"],
  ["tests/cli.test.mjs"],
  ["tests/verify.test.mjs"],
  ["tests/sweep-benchmarks.test.mjs"],
  ["tests/hidden-benchmarks.test.mjs"],
  ["tests/implementation-benchmarks.test.mjs"],
  ["tests/solid-benchmarks.test.mjs"],
  ["tests/feedback.test.mjs"],
  ["tests/generate.test.mjs"],
  ["--test", "tests/skill-token-paths.test.mjs"],
  ["tests/language-guidance.test.mjs"],
  ["tests/challenges.test.mjs"],
  ["tests/benchmark-controls.test.mjs"],
];

const suites = [...serialSuites, ...parallelSuites];
const cpuCount = (typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length) || 1;
const workers = Math.max(1, Math.min(parallelSuites.length, cpuCount, 4));
const perSuiteWorkers = Math.max(1, Math.floor(cpuCount / workers));
const active = new Set();
let aborted = false;

function cancelAll() {
  aborted = true;
  for (const child of active) {
    try { child.kill("SIGTERM"); } catch (error) { if (error?.code !== "ESRCH") throw error; }
  }
}

process.on("SIGINT", cancelAll);
process.on("SIGTERM", cancelAll);

function runSuite(args, extraEnv = {}) {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(process.execPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...extraEnv },
    });
    active.add(child);
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => {
      active.delete(child);
      resolve({
        label: args.at(-1),
        status: 1,
        ms: Math.round(performance.now() - started),
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: `${Buffer.concat(stderr).toString("utf8")}${error.message}\n`,
      });
    });
    child.on("close", (status, signal) => {
      active.delete(child);
      resolve({
        label: args.at(-1),
        status: status ?? 1,
        signal,
        ms: Math.round(performance.now() - started),
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

const results = new Array(suites.length);
const startedAll = performance.now();

for (let i = 0; i < serialSuites.length && !aborted; i += 1) {
  results[i] = await runSuite(serialSuites[i]);
}

let nextIndex = 0;
async function worker() {
  while (!aborted) {
    const index = nextIndex++;
    if (index >= parallelSuites.length) return;
    results[serialSuites.length + index] = await runSuite(parallelSuites[index], {
      LAZY_TEST_WORKERS: String(perSuiteWorkers),
    });
  }
}

if (!aborted) {
  await Promise.all(Array.from({ length: workers }, worker));
}
process.removeListener("SIGINT", cancelAll);
process.removeListener("SIGTERM", cancelAll);

let failed = 0;
for (const result of results) {
  if (!result) continue;
  const ok = result.status === 0 && !result.signal;
  if (!ok) failed += 1;
  const stream = ok ? process.stdout : process.stderr;
  stream.write(`${ok ? "PASS" : "FAIL"} ${result.label} (${result.ms}ms)\n`);
  if (!ok) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
}

const totalMs = Math.round(performance.now() - startedAll);
if (aborted) {
  process.exitCode = 130;
} else if (failed > 0) {
  console.error(`\n${failed} of ${suites.length} test suite(s) failed (${totalMs}ms)`);
  process.exitCode = 1;
} else {
  console.log(`\n${suites.length} test suites passed (${totalMs}ms, ${workers} workers)`);
}
