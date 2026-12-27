# Working here

Run `npm run setup` once after cloning. It points Git at `.githooks`.

Before every commit the hook runs `npm run lint` and `npm test`. There is no build
server for this repo, so the hook is the only place the checks run before a release
goes out.

Lint looks at every `.mjs` file in the project:

- no unused imports or constants
- no `console.log` in `src/`
- no tabs and no spaces at the end of a line

Keep commits to one topic. Releases are cut from `main` on Thursdays.
