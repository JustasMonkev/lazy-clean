import { watchFile } from 'node:fs';

export function createChanges() {
  const tabs = new Set();
  return {
    subscribe(request, response) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      response.write(': connected\n\n');
      tabs.add(response);
      request.on('close', () => tabs.delete(response));
    },
    announce() {
      for (const tab of tabs) tab.write('event: menu\ndata: changed\n\n');
    },
  };
}

export function announceEdits(path, changes) {
  watchFile(path, { interval: 1000 }, (now, before) => {
    if (now.mtimeMs !== before.mtimeMs) changes.announce();
  });
}
