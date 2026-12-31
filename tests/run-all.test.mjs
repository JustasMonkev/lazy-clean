#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runSuites } from "./run-all.mjs";

const RUN_ALL_URL = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "run-all.mjs")).href;

let failures = 0;

async function check(description, fn) {
  try {
    await fn();
    console.log(`ok   ${description}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${description}: ${error.message}`);
  }
}

function createCollector() {
  let text = "";
  return {
    stream: {
      write(chunk) {
        text += chunk;
      },
    },
    read() {
      return text;
    },
  };
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lazy-run-all-"));
  return Promise.resolve().then(() => fn(dir)).finally(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

function waitForFile(dir, fileName, signal, timeoutMs = 5000) {
  const filePath = join(dir, fileName);
  if (existsSync(filePath)) return Promise.resolve(filePath);
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      watcher.close();
      signal.removeEventListener("abort", onAbort);
      fn(value);
    };
    const onAbort = () => finish(reject, new Error(`runner exited before creating ${filePath}`));
    const timer = setTimeout(() => finish(reject, new Error(`timed out waiting for ${filePath}`)), timeoutMs);
    const watcher = watch(dir, () => {
      if (existsSync(filePath)) finish(resolve, filePath);
    });
    watcher.on("error", (error) => finish(reject, error));
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
    else if (existsSync(filePath)) finish(resolve, filePath);
  });
}

function waitForClose(child, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`runner hung past ${timeoutMs}ms\nstdout: ${stdout}\nstderr: ${stderr}`));
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout, stderr });
    });
  });
}

function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
  if (process.platform !== "linux") return true;
  try {
    return !/^State:[ \t]+[ZX]\b/mu.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return false;
    throw error;
  }
}

await check("runs serial suites isolated first, then parallel suites with LAZY_TEST_WORKERS", () => withTempDir(async (dir) => {
  const eventsFile = join(dir, "events.log");
  const serial1 = join(dir, "serial-1.mjs");
  const serial2 = join(dir, "serial-2.mjs");
  const parallel1 = join(dir, "parallel-1.mjs");
  const parallel2 = join(dir, "parallel-2.mjs");

  writeFileSync(serial1, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`serial-1:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
await new Promise((resolve) => setTimeout(resolve, 30));
appendFileSync(${JSON.stringify(eventsFile)}, "serial-1:end\\n");
process.stdout.write("serial-1-secret-stdout\\n");
`);
  writeFileSync(serial2, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`serial-2:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
appendFileSync(${JSON.stringify(eventsFile)}, "serial-2:end\\n");
`);
  writeFileSync(parallel1, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`parallel-1:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
process.stdout.write("parallel-1-secret-stdout\\n");
`);
  writeFileSync(parallel2, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`parallel-2:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
`);

  const hadWorkers = Object.prototype.hasOwnProperty.call(process.env, "LAZY_TEST_WORKERS");
  const priorWorkers = process.env.LAZY_TEST_WORKERS;
  delete process.env.LAZY_TEST_WORKERS;

  const stdout = createCollector();
  const stderr = createCollector();
  let code;
  try {
    code = await runSuites({
      serial: [[serial1], [serial2]],
      parallel: [[parallel1], [parallel2]],
      stdout: stdout.stream,
      stderr: stderr.stream,
    });
  } finally {
    if (hadWorkers) process.env.LAZY_TEST_WORKERS = priorWorkers;
    else delete process.env.LAZY_TEST_WORKERS;
  }

  assert.equal(code, 0);
  assert.equal(stderr.read(), "");

  const out = stdout.read();
  for (const file of [serial1, serial2, parallel1, parallel2]) {
    assert.ok(out.includes(`PASS ${file} (`), out);
  }
  assert.match(out, /4 test suites passed/u);
  assert.ok(!out.includes("serial-1-secret-stdout"), out);
  assert.ok(!out.includes("parallel-1-secret-stdout"), out);

  const events = readFileSync(eventsFile, "utf8").trim().split("\n");
  assert.deepEqual(events.slice(0, 4), [
    "serial-1:start:",
    "serial-1:end",
    "serial-2:start:",
    "serial-2:end",
  ]);
  const parallelEvents = events.slice(4).sort();
  assert.equal(parallelEvents.length, 2);
  assert.match(parallelEvents[0], /^parallel-1:start:[1-9]\d*$/u);
  assert.match(parallelEvents[1], /^parallel-2:start:[1-9]\d*$/u);
}));

await check("dumps failing suite stdout and stderr while keeping passing suites quiet", () => withTempDir(async (dir) => {
  const passFile = join(dir, "pass.mjs");
  const failFile = join(dir, "fail.mjs");

  writeFileSync(passFile, `process.stdout.write("pass-hidden-stdout\\n");
process.stderr.write("pass-hidden-stderr\\n");
`);
  writeFileSync(failFile, `process.stdout.write("fail-visible-stdout\\n");
process.stderr.write("fail-visible-stderr\\n");
process.exitCode = 1;
`);

  const stdout = createCollector();
  const stderr = createCollector();
  const code = await runSuites({
    serial: [],
    parallel: [[passFile], [failFile]],
    stdout: stdout.stream,
    stderr: stderr.stream,
  });

  assert.equal(code, 1);

  const out = stdout.read();
  const err = stderr.read();
  assert.ok(out.includes(`PASS ${passFile} (`), out);
  assert.ok(out.includes("fail-visible-stdout\n"), out);
  assert.ok(!out.includes("pass-hidden-stdout"), out);
  assert.ok(err.includes(`FAIL ${failFile} (`), err);
  assert.ok(err.includes("fail-visible-stderr\n"), err);
  assert.ok(!err.includes("pass-hidden-stderr"), err);
  assert.match(err, /1 of 2 test suite\(s\) failed/u);
}));

for (const [signal, phase] of [["SIGINT", "serial"], ["SIGTERM", "parallel"]]) {
  await check(`exits 130 and kills active ${phase} child cleanly on ${signal}`, () => withTempDir(async (dir) => {
    const readyTmp = join(dir, "ready.tmp");
    const readyFile = join(dir, "ready.pid");
    const neverStartedFile = join(dir, "never-started.flag");
    const sleeperFile = join(dir, "sleeper.mjs");
    const afterFile = join(dir, "after.mjs");

    writeFileSync(sleeperFile, `import { renameSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(readyTmp)}, String(process.pid));
renameSync(${JSON.stringify(readyTmp)}, ${JSON.stringify(readyFile)});
const keepAlive = setInterval(() => {}, 1000);
setTimeout(() => {
  clearInterval(keepAlive);
  process.exit(2);
}, 15_000);
`);
    writeFileSync(afterFile, `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(neverStartedFile)}, "started");
`);

    const serial = phase === "serial" ? [[sleeperFile]] : [];
    const parallel = phase === "serial" ? [[afterFile]] : [[sleeperFile]];

    if (process.platform === "win32") {
      const stdout = createCollector();
      const stderr = createCollector();
      const aborted = new AbortController();
      const runPromise = runSuites({
        serial,
        parallel,
        stdout: stdout.stream,
        stderr: stderr.stream,
      }).finally(() => aborted.abort());
      await waitForFile(dir, "ready.pid", aborted.signal);
      const childPid = Number(readFileSync(readyFile, "utf8"));
      assert.equal(isProcessRunning(childPid), true);
      process.emit(signal);
      const code = await runPromise;
      assert.equal(code, 130);
      assert.equal(existsSync(neverStartedFile), false);
      assert.equal(isProcessRunning(childPid), false);
      return;
    }

    const harnessFile = join(dir, "harness.mjs");
    writeFileSync(harnessFile, `import { runSuites } from ${JSON.stringify(RUN_ALL_URL)};
process.exitCode = await runSuites({
  serial: ${JSON.stringify(serial)},
  parallel: ${JSON.stringify(parallel)},
});
`);

    const runner = spawn(process.execPath, [harnessFile], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const aborted = new AbortController();
    const closePromise = waitForClose(runner).finally(() => aborted.abort());
    try {
      await waitForFile(dir, "ready.pid", aborted.signal);
      const childPid = Number(readFileSync(readyFile, "utf8"));
      assert.equal(isProcessRunning(childPid), true);
      runner.kill(signal);
      const result = await closePromise;
      assert.equal(result.status, 130, `stderr:\n${result.stderr}\nstdout:\n${result.stdout}`);
      assert.equal(result.signal, null);
      assert.equal(existsSync(neverStartedFile), false);
      assert.equal(isProcessRunning(childPid), false);
    } catch (error) {
      runner.kill("SIGKILL");
      throw error;
    }
  }));
}

await check("terminates suite descendants before returning 130 on SIGTERM", () => withTempDir(async (dir) => {
  const grandchildTmp = join(dir, "grandchild.tmp");
  const grandchildPidFile = join(dir, "grandchild.pid");
  const grandchildScript = join(dir, "grandchild.mjs");
  const parentScript = join(dir, "parent.mjs");

  writeFileSync(grandchildScript, `import { renameSync, writeFileSync } from "node:fs";
process.on("SIGTERM", () => {});
writeFileSync(${JSON.stringify(grandchildTmp)}, String(process.pid));
renameSync(${JSON.stringify(grandchildTmp)}, ${JSON.stringify(grandchildPidFile)});
const keepAlive = setInterval(() => {}, 1000);
setTimeout(() => {
  clearInterval(keepAlive);
  process.exit(2);
}, 15_000);
`);
  writeFileSync(parentScript, `import { spawn } from "node:child_process";
const child = spawn(process.execPath, [${JSON.stringify(grandchildScript)}], { stdio: "ignore" });
const keepAlive = setInterval(() => {}, 1000);
setTimeout(() => {
  clearInterval(keepAlive);
  child.kill("SIGKILL");
  process.exit(2);
}, 15_000);
`);

  let grandchildPid = null;
  const cleanupGrandchild = () => {
    if (!grandchildPid) return;
    try {
      process.kill(grandchildPid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };

  if (process.platform === "win32") {
    const stdout = createCollector();
    const stderr = createCollector();
    const aborted = new AbortController();
    const runPromise = runSuites({
      serial: [],
      parallel: [[parentScript]],
      stdout: stdout.stream,
      stderr: stderr.stream,
    }).finally(() => aborted.abort());
    try {
      await waitForFile(dir, "grandchild.pid", aborted.signal);
      grandchildPid = Number(readFileSync(grandchildPidFile, "utf8"));
      assert.equal(isProcessRunning(grandchildPid), true);
      process.emit("SIGTERM");
      const code = await runPromise;
      assert.equal(code, 130);
      assert.equal(isProcessRunning(grandchildPid), false);
    } finally {
      cleanupGrandchild();
    }
    return;
  }

  const harnessFile = join(dir, "grandchild-harness.mjs");
  writeFileSync(harnessFile, `import { runSuites } from ${JSON.stringify(RUN_ALL_URL)};
process.exitCode = await runSuites({
  serial: [],
  parallel: [${JSON.stringify([parentScript])}],
});
`);

  const runner = spawn(process.execPath, [harnessFile], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const aborted = new AbortController();
  const closePromise = waitForClose(runner).finally(() => aborted.abort());
  try {
    await waitForFile(dir, "grandchild.pid", aborted.signal);
    grandchildPid = Number(readFileSync(grandchildPidFile, "utf8"));
    assert.equal(isProcessRunning(grandchildPid), true);
    runner.kill("SIGTERM");
    const result = await closePromise;
    assert.equal(result.status, 130, `stderr:\n${result.stderr}\nstdout:\n${result.stdout}`);
    assert.equal(result.signal, null);
    assert.equal(isProcessRunning(grandchildPid), false);
  } catch (error) {
    runner.kill("SIGKILL");
    throw error;
  } finally {
    cleanupGrandchild();
  }
}));

await check("preserves explicit LAZY_TEST_WORKERS=1 without overlapping parallel suites", () => withTempDir(async (dir) => {
  const eventsFile = join(dir, "events.log");
  const serialSuite = join(dir, "serial.mjs");
  const parallel1 = join(dir, "parallel-1.mjs");
  const parallel2 = join(dir, "parallel-2.mjs");

  writeFileSync(serialSuite, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`serial:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
`);
  writeFileSync(parallel1, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`parallel-1:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
await new Promise((resolve) => setTimeout(resolve, 60));
appendFileSync(${JSON.stringify(eventsFile)}, "parallel-1:end\\n");
`);
  writeFileSync(parallel2, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(eventsFile)}, \`parallel-2:start:\${process.env.LAZY_TEST_WORKERS ?? ""}\\n\`);
await new Promise((resolve) => setTimeout(resolve, 60));
appendFileSync(${JSON.stringify(eventsFile)}, "parallel-2:end\\n");
`);

  const stdout1 = createCollector();
  const stderr1 = createCollector();
  const code1 = await runSuites({
    serial: [[serialSuite]],
    parallel: [[parallel1], [parallel2]],
    stdout: stdout1.stream,
    stderr: stderr1.stream,
    env: { ...process.env, LAZY_TEST_WORKERS: "1" },
  });

  assert.equal(code1, 0);
  assert.equal(stderr1.read(), "");
  assert.match(stdout1.read(), /3 test suites passed \([^)]*, 1 workers\)/u);
  assert.deepEqual(readFileSync(eventsFile, "utf8").trim().split("\n"), [
    "serial:1",
    "parallel-1:start:1",
    "parallel-1:end",
    "parallel-2:start:1",
    "parallel-2:end",
  ]);

  writeFileSync(eventsFile, "");
  const stdout2 = createCollector();
  const stderr2 = createCollector();
  const code2 = await runSuites({
    serial: [[serialSuite]],
    parallel: [[parallel1], [parallel2]],
    stdout: stdout2.stream,
    stderr: stderr2.stream,
    env: { ...process.env, LAZY_TEST_WORKERS: "2" },
  });

  assert.equal(code2, 0);
  assert.equal(stderr2.read(), "");
  assert.match(stdout2.read(), /3 test suites passed \([^)]*, 2 workers\)/u);
  const events2 = readFileSync(eventsFile, "utf8").trim().split("\n");
  assert.equal(events2[0], "serial:2");
  const parallelStarts = events2.filter((line) => line.includes(":start:")).sort();
  assert.deepEqual(parallelStarts, ["parallel-1:start:1", "parallel-2:start:1"]);
}));

await check("gives the first parallel suite the largest share without exceeding the worker budget", () => withTempDir(async (dir) => {
  const eventsFile = join(dir, "events.log");
  const suite = join(dir, "suite.mjs");
  writeFileSync(suite, `import { appendFileSync } from "node:fs";
const { LAZY_TEST_WORKERS } = process.env;
appendFileSync(${JSON.stringify(eventsFile)}, process.argv[2] + ":" + LAZY_TEST_WORKERS + "\\n");
await new Promise((resolve) => setTimeout(resolve, 200));
appendFileSync(${JSON.stringify(eventsFile)}, process.argv[2] + ":-" + LAZY_TEST_WORKERS + "\\n");
`);

  for (const [budget, shares] of [
    [1, [1, 1, 1, 1]],
    [4, [2, 1, 1, 1]],
    [8, [5, 1, 1, 1]],
    [12, [6, 2, 2, 2]],
  ]) {
    writeFileSync(eventsFile, "");
    assert.equal(await runSuites({
      serial: [],
      parallel: [[suite, "0"], [suite, "1"], [suite, "2"], [suite, "3"]],
      stdout: createCollector().stream,
      stderr: createCollector().stream,
      env: { ...process.env, LAZY_TEST_WORKERS: String(budget) },
    }), 0);
    const events = readFileSync(eventsFile, "utf8").trim().split("\n").map((line) => line.split(":").map(Number));
    const started = [];
    let inUse = 0;
    let peak = 0;
    for (const [index, change] of events) {
      if (change > 0) started[index] = change;
      inUse += change;
      peak = Math.max(peak, inUse);
    }
    assert.ok(peak <= budget, `budget ${budget} peaked at ${peak}`);
    assert.deepEqual(started, shares);
  }
}));

if (failures > 0) {
  console.error(`\n${failures} test(s) failed`);
  process.exitCode = 1;
} else {
  console.log("\nall run-all tests passed");
}
