# logdesk

The state behind a terminal log viewer: which logs are open, how each one is
shown, and how the window is laid out. Drawing happens elsewhere.

```js
import { loadDesk, saveDesk } from 'logdesk';

const desk = await loadDesk('desk.json');
const tab = desk.open('/var/log/nginx/access.log', { level: 'warn' });
desk.set(tab.id, { context: 5 });
await saveDesk('desk.json', desk);
```

| Call | What it does |
| --- | --- |
| `open(source, settings?)` | opens a log in a new tab and shows it |
| `set(id, settings)` | changes how a tab is shown |
| `undo()` | takes back the last `set` |
| `activate(id)` | shows a tab |
| `close(id)` | closes a tab |
| `reopen()` | brings back the tab that was closed last |
| `resizeSidebar(columns)` | changes the width of the file list |
| `tabs()`, `active()`, `sidebar()` | read the current state |
| `save()` | returns the state as plain JSON data |
| `subscribe(listener)` | calls `listener` after every change, returns a function that stops it |

All settings are listed in [docs/state.md](docs/state.md).

`logdesk-tabs desk.json` prints the tabs of a saved desk.

Run the tests with `npm test`.
