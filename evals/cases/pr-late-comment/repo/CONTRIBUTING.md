# Contributing

Run the tests with `npm test`. There is nothing to install.

Work on a branch and open a pull request against `main`. CI runs the tests, and
`review-bot` reads the diff again after every push. It usually needs about half a
minute, and its check stays pending until it is done.

A pull request can merge when the checks are green and every review comment is
dealt with: either the code changed, or there is a reply that says why not.

Keep prices in cents everywhere except at the edges, and use the helpers in
`src/money.js` to convert.
