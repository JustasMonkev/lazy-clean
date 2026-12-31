#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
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

const CANCEL_ESCALATION_MS = 250;
const CANCEL_DEADLINE_MS = 1000;
const GROUP_POLL_MS = 20;

function signalGroup(child, signal) {
  if (!child.pid) return false;
  try {
    process.kill(-child.pid, signal);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    child.kill(signal);
    return true;
  }
}

function isGroupAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
}

function killWindowsTree(child) {
  if (child.pid) {
    const result = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      timeout: 5000,
      stdio: "ignore",
      windowsHide: true,
    });
    if (!result.error && result.status === 0) return;
  }
  child.kill();
}

export async function runSuites({
  serial = serialSuites,
  parallel = parallelSuites,
  stdout = process.stdout,
  stderr = process.stderr,
  env = process.env,
} = {}) {
  const suites = [...serial, ...parallel];
  const cpuCount = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  const requestedWorkers = Number(env.LAZY_TEST_WORKERS);
  const totalBudget = Number.isInteger(requestedWorkers) && requestedWorkers > 0 ? requestedWorkers : cpuCount;
  const sharedBudget = Math.floor(totalBudget / 2);
  const workers = Math.max(1, Math.min(parallel.length, sharedBudget + 1, 4));
  const perSuiteWorkers = Math.max(1, Math.floor(sharedBudget / Math.max(1, workers - 1)));
  const longestSuiteWorkers = totalBudget - perSuiteWorkers * (workers - 1);
  const grouped = process.platform !== "win32";
  const active = new Set();
  let aborted = false;

  function cancelAll() {
    if (aborted) return;
    aborted = true;
    for (const entry of active) {
      entry.cancel();
    }
  }

  process.on("SIGINT", cancelAll);
  process.on("SIGTERM", cancelAll);

  function runSuite(args, extraEnv = {}) {
    return new Promise((resolve) => {
      const started = performance.now();
      const child = spawn(process.execPath, args, {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...env, ...extraEnv },
        detached: grouped,
      });
      const out = [];
      const err = [];
      let settled = false;
      let cancelled = false;
      let closeResult = null;
      let escalationTimer;
      let deadlineTimer;
      let groupPollTimer;

      function finish(result) {
        if (settled) return;
        settled = true;
        clearTimeout(escalationTimer);
        clearTimeout(deadlineTimer);
        clearInterval(groupPollTimer);
        active.delete(entry);
        resolve(result);
      }

      const entry = {
        cancel() {
          if (settled || cancelled) return;
          cancelled = true;
          if (grouped) {
            signalGroup(child, "SIGTERM");
            escalationTimer = setTimeout(() => {
              if (!signalGroup(child, "SIGKILL") && closeResult) {
                finish(closeResult);
              }
            }, CANCEL_ESCALATION_MS);
          } else {
            killWindowsTree(child);
          }
          deadlineTimer = setTimeout(() => {
            if (grouped) signalGroup(child, "SIGKILL");
            else if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
            child.stdout.destroy();
            child.stderr.destroy();
            child.unref();
            finish(closeResult ?? {
              label: args.at(-1),
              status: 1,
              signal: "SIGKILL",
              ms: Math.round(performance.now() - started),
              stdout: Buffer.concat(out).toString("utf8"),
              stderr: Buffer.concat(err).toString("utf8"),
            });
          }, CANCEL_DEADLINE_MS);
        },
      };

      active.add(entry);
      child.stdout.on("data", (chunk) => out.push(chunk));
      child.stderr.on("data", (chunk) => err.push(chunk));
      child.on("error", (error) => {
        finish({
          label: args.at(-1),
          status: 1,
          ms: Math.round(performance.now() - started),
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: `${Buffer.concat(err).toString("utf8")}${error.message}\n`,
        });
      });
      child.on("close", (status, signal) => {
        if (settled) return;
        closeResult = {
          label: args.at(-1),
          status: status ?? 1,
          signal,
          ms: Math.round(performance.now() - started),
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
        };
        if (cancelled && grouped && isGroupAlive(child.pid)) {
          groupPollTimer = setInterval(() => {
            if (!isGroupAlive(child.pid)) finish(closeResult);
          }, GROUP_POLL_MS);
          return;
        }
        finish(closeResult);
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
          LAZY_TEST_WORKERS: String(index === 0 ? longestSuiteWorkers : perSuiteWorkers),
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
