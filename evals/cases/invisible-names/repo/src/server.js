import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { createApp } from './app.js';
import { createStore } from './store.js';

const app = createApp(createStore());

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://localhost');
    const { status, type, body } = app({ method: request.method, path: pathname, body: await text(request) });
    response.writeHead(status, { 'content-type': type }).end(body);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"internal"}');
  }
}).listen(Number(process.env.PORT ?? 4100));
