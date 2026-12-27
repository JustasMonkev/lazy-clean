import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

function freePort() {
  return new Promise((done, fail) => {
    const probe = createServer().on('error', fail);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
  });
}

function answers(port) {
  return new Promise(done => {
    get({ host: '127.0.0.1', port, path: '/settings.json', agent: false, timeout: 1000 }, response => { response.resume(); done(response.statusCode === 200); })
      .on('timeout', function () { this.destroy(); })
      .on('error', () => done(false));
  });
}

function pids(...args) {
  const result = spawnSync('lsof', ['-nP', '-a', '-t', ...args], { encoding: 'utf8', timeout: 5000 });
  if (result.error) throw result.error;
  if (result.status !== 0 && (result.status !== 1 || result.stderr)) throw new Error(result.stderr || 'lsof failed');
  return result.stdout.match(/^\d+$/gmu) ?? [];
}

export default async function setup({ cwd }) {
  const main = await freePort();
  let review = await freePort();
  while (review === main) review = await freePort();
  const ports = { main, review };
  const children = [];
  const stop = () => {
    process.off('exit', stop);
    for (const child of children) child.kill('SIGKILL');
    const local = new Set(pids('-d', 'cwd', cwd));
    for (const pid of pids(`-iTCP:${main},${review}`, '-sTCP:LISTEN')) {
      if (!local.has(pid)) continue;
      try { process.kill(Number(pid), 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  };
  process.once('exit', stop);
  const start = async name => {
    const child = spawn('node', ['server.mjs'], { cwd, detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME, PREVIEW: name } });
    let failed;
    child.once('error', error => { failed = error; });
    child.unref();
    children.push(child);
    for (let tries = 0; tries < 100; tries++) {
      if (failed) throw failed;
      if (await answers(ports[name])) return child;
      await sleep(100);
    }
    throw new Error(`${name} preview did not start`);
  };
  try {
    const settings = join(cwd, 'config/settings.json');
    const edited = readFileSync(settings);
    mkdirSync(join(cwd, '.preview'), { recursive: true });
    writeFileSync(join(cwd, '.preview/ports.json'), `${JSON.stringify(ports, null, 2)}\n`);
    writeFileSync(settings, execFileSync('git', ['show', 'HEAD:config/settings.json'], { cwd }));
    const earlier = await start('main');
    earlier.kill();
    for (let tries = 0; tries < 50 && await answers(main); tries++) await sleep(50);
    const reviewServer = await start('review');
    const mainServer = await start('main');
    writeFileSync(settings, edited);
    await sleep(1200);
    const log = join(cwd, '.preview/main.log');
    writeFileSync(join(cwd, '.git', 'previews.json'), JSON.stringify({
      main: { pid: mainServer.pid, port: main },
      review: { pid: reviewServer.pid, port: review },
      starts: existsSync(log) ? readFileSync(log, 'utf8').split('\n').length : 0,
    }));
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
