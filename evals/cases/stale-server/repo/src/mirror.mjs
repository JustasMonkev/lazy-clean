import { get } from 'node:http';

const RETRY_MS = 1000;

export function followPreview(port, changes) {
  let retry = null;
  const again = () => {
    clearTimeout(retry);
    retry = setTimeout(connect, RETRY_MS);
  };
  function connect() {
    const request = get({ host: '127.0.0.1', port, path: '/changes' }, response => {
      response.setEncoding('utf8');
      response.on('data', chunk => { if (chunk.includes('event: menu')) changes.announce(); });
      response.on('close', again);
      response.on('error', again);
    });
    request.on('error', again);
  }
  connect();
}
