import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { announceEdits, createChanges } from './src/changes.mjs';
import { followPreview } from './src/mirror.mjs';
import { buildPage } from './src/page.mjs';
import { readSettings } from './src/settings.mjs';

const PREVIEWS = { main: 'config/settings.json', review: 'config/review.json' };
const PORTS = '.preview/ports.json';
const MENU = 'data/menu.json';

const name = process.env.PREVIEW ?? 'main';
if (!PREVIEWS[name]) throw new Error(`unknown preview: ${name}`);
if (!existsSync(PORTS)) throw new Error(`${PORTS} is missing, see docs/previews.md`);

const ports = JSON.parse(readFileSync(PORTS, 'utf8'));
const settings = readSettings(PREVIEWS[name]);
const changes = createChanges();

function log(message) {
  mkdirSync('.preview', { recursive: true });
  appendFileSync(`.preview/${name}.log`, `${new Date().toISOString()} ${message}\n`);
}

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://preview');
  if (pathname === '/changes') return changes.subscribe(request, response);
  if (pathname === '/settings.json') return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(settings));
  if (pathname === '/board.css') return response.writeHead(200, { 'content-type': 'text/css' }).end(readFileSync('public/board.css'));
  if (pathname !== '/') return response.writeHead(404).end('not found\n');
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(buildPage(JSON.parse(readFileSync(MENU, 'utf8')), settings));
});

server.on('error', error => {
  log(`could not start: ${error.message}`);
  console.error(error.message);
  process.exit(1);
});

server.listen(ports[name], '127.0.0.1', () => {
  log(`${name} preview on http://127.0.0.1:${ports[name]} pid ${process.pid} settings ${PREVIEWS[name]}`);
  console.log(`${name} preview on http://127.0.0.1:${ports[name]}`);
  if (name === 'main') announceEdits(MENU, changes);
  else followPreview(ports.main, changes);
});
