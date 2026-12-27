import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createStore, loadParcels } from './store.js';

const handle = createApp({ store: createStore(loadParcels()), maxLimit: Number(process.env.PAGE_LIMIT ?? 50) });
const port = Number(process.env.PORT ?? 8080);

const server = createServer((request, response) => {
  const { status, body } = handle(request);
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
});

server.listen(port, () => console.log(`parcels-api on ${port}`));
process.on('SIGTERM', () => server.close());
