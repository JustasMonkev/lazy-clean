#!/usr/bin/env node
import { spawn } from "node:child_process";
import os from "node:os";
import { pathToFileURL } from "node:url";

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
  ["tests/run-all.test.mjs"],
];

export async function runSuites({
  serial = serialSuites,
  parallel = parallelSuites,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const suites = [...serial, ...parallel];
  const cpuCount = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  const workers = Math.max(1, Math.min(parallel.length, cpuCount, 4));
  const perSuiteWorkers = Math.max(1, Math.floor(cpuCount / workers));
  const active = new Set();
  let aborted = false;

  function cancelAll() {
    aborted = true;
    for (const child of active) {
      child.kill("SIGTERM");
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
      const out = [];
      const err = [];
      child.stdout.on("data", (chunk) => out.push(chunk));
      child.stderr.on("data", (chunk) => err.push(chunk));
      child.on("error", (error) => {
        active.delete(child);
        resolve({
          label: args.at(-1),
          status: 1,
          ms: Math.round(performance.now() - started),
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: `${Buffer.concat(err).toString("utf8")}${error.message}\n`,
        });
      });
      child.on("close", (status, signal) => {
        active.delete(child);
        resolve({
          label: args.at(-1),
          status: status ?? 1,
          signal,
          ms: Math.round(performance.now() - started),
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
        });
      });
    });
  }

  const results = new Array(suites.length);
  const startedAll = performance.now();

  try {
    for (let i = 0; i < serial.length && !aborted; i += 1) {
      results[i] = await runSuite(serial[i]);
    }

    let nextIndex = 0;
    async function worker() {
      while (!aborted) {
        const index = nextIndex++;
        if (index >= parallel.length) return;
        results[serial.length + index] = await runSuite(parallel[index], {
          LAZY_TEST_WORKERS: String(perSuiteWorkers),
        });
      }
    }

    if (!aborted) {
      await Promise.all(Array.from({ length: workers }, worker));
    }
  } finally {
    process.removeListener("SIGINT", cancelAll);
    process.removeListener("SIGTERM", cancelAll);
  }

  let failed = 0;
  for (const result of results) {
    if (!result) continue;
    const ok = result.status === 0 && !result.signal;
    if (!ok) failed += 1;
    const stream = ok ? stdout : stderr;
    stream.write(`${ok ? "PASS" : "FAIL"} ${result.label} (${result.ms}ms)\n`);
    if (!ok) {
      if (result.stdout) stdout.write(result.stdout);
      if (result.stderr) stderr.write(result.stderr);
    }
  }

  const totalMs = Math.round(performance.now() - startedAll);
  if (aborted) return 130;
  if (failed > 0) {
    stderr.write(`\n${failed} of ${suites.length} test suite(s) failed (${totalMs}ms)\n`);
    return 1;
  }
  stdout.write(`\n${suites.length} test suites passed (${totalMs}ms, ${workers} workers)\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runSuites();
}
