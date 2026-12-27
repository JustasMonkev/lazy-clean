# webhook-relay

Takes webhooks from partners, drops repeats and passes each event on once.

```js
import { createRelay } from './src/relay.js';

const relay = createRelay({ send: event => post(event), secret: process.env.RELAY_SECRET });
relay.accept(body, signature);
await relay.pump();
```

## How it works

- `src/signature.js` checks the partner's HMAC signature.
- `src/dedupe.js` remembers event ids for `dedupeWindowMs`. A repeat is dropped and
  extends the window for its id, so a partner that keeps resending the same event
  stays quiet for as long as it keeps resending.
- `src/outbox.js` holds events until they are delivered. Failed sends wait longer
  each time (`src/backoff.js`) and are parked after `maxAttempts`.
- `relay.snapshot()` and `createRelay({ snapshot })` carry the state over a restart.

## Checks

- `npm test` runs the unit tests.
- `npm run check:full` is the release check, see [docs/release.md](docs/release.md).
