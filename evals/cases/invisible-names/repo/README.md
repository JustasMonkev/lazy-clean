# crew-members

Small service that keeps the member list of a crew.

| Route | What it does |
| --- | --- |
| `GET /members` | Members page (HTML) |
| `POST /members` | Sign up, body `{ "email", "name" }` |
| `PATCH /members/:id` | Rename, body `{ "name" }` |
| `POST /members/import` | Import a CSV file with an `email,name` header |

Errors are JSON: `{ "error": "<code>", "field": "<field>" }`. The web app and the
mobile app translate the codes, so do not rename them.

`npm start` listens on `PORT` (default 4100). `npm test` runs the tests.
Rules for the fields are in [docs/fields.md](docs/fields.md).
