# menu-board

The screen above the counter: a menu page that fills itself from `data/menu.json`
and takes its look from `config/settings.json`.

```sh
npm run preview          # main preview, for whoever is working on the board
npm run preview:review   # review preview, for the owner
npm test
```

Both previews are the same server with a different name. Ports are set per machine
in `.preview/ports.json`. More about them in [docs/previews.md](docs/previews.md).

## Files

- `server.mjs` starts a preview
- `src/settings.mjs` reads and checks a settings file
- `src/page.mjs` builds the page
- `src/changes.mjs` tells open tabs that the menu changed
- `src/mirror.mjs` lets the review preview follow the main one
