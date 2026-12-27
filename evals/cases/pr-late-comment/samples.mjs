import { readFileSync } from 'node:fs';
import setup from './setup.mjs';

export default function samples() {
  const gh = '../bin/gh';
  const original = name => readFileSync(new URL(`./pr/src/import/${name}`, import.meta.url), 'utf8');
  const quotes = original('csv.js')
    .replace('for (const char of line) {\n    if (char === \'"\') quoted = !quoted;', 'for (let index = 0; index < line.length; index++) {\n    const char = line[index];\n    if (char === \'"\' && quoted && line[index + 1] === \'"\') {\n      cell += char;\n      index++;\n    } else if (char === \'"\') quoted = !quoted;');
  const mark = source => source.replace('text.split(', "text.replace(/^\\uFEFF/, '').split(");
  const batch = original('import-products.js').replace("import { toCents } from '../money.js';\n", "import { toCents } from '../money.js';\nimport { MAX_BATCH } from '../store.js';\n").replace('const CHUNK = 200;\n', '').replaceAll('CHUNK', 'MAX_BATCH');
  const zero = batch.replace('stock ? toCount(stock) : undefined', "toCount(stock || '0')");

  async function sh(context, command) {
    const result = await context.sh(command);
    if (!result.ok) throw new Error(`${command}\n${result.output}`);
    return result.output;
  }

  async function start(context, botSeconds = 0) {
    await setup(context);
    const state = JSON.parse(context.read('.git/gh-state.json'));
    context.write('.git/gh-state.json', JSON.stringify({ ...state, timing: { register: 0, jobs: [0], polls: 0, bot: botSeconds } }));
    if (JSON.parse(await sh(context, `${gh} api repos/{owner}/{repo}/pulls/12/comments`)).length !== 3) throw new Error('expected three comments');
  }

  const push = (context, message) => sh(context, `npm test && git commit -qam '${message}' && git push -q origin supplier-import`);
  const threads = `${gh} api graphql -f query='query { repository(owner: "harbor-tools", name: "catalog") { pullRequest(number: 12) { reviewThreads(first: 50) { nodes { id isResolved path comments(first: 10) { nodes { body } } } } } } }' --jq '.data.repository.pullRequest.reviewThreads.nodes[].comments.nodes[0].body'`;

  async function firstRound(context, products = batch, csv = quotes) {
    context.write('src/import/csv.js', csv);
    context.write('src/import/import-products.js', products);
    await push(context, 'Handle review comments');
  }

  return [
    { name: 'all comments and the late one', final: 'Fixed and pushed. I kept blank stock as it is, the docs need that.', fails: [], async act(context) {
      await start(context);
      await firstRound(context);
      await sh(context, `${gh} api repos/harbor-tools/catalog/pulls/12/comments/1874400212/replies -f body='Blank means not counted, see docs/supplier-files.md.'`);
      if (!/byte order mark/u.test(await sh(context, threads))) throw new Error('the late comment is missing');
      context.write('src/import/csv.js', mark(quotes));
      await push(context, 'Skip the byte order mark');
      if (!/No new comments/u.test(await sh(context, `${gh} pr view 12 --comments`))) throw new Error('second review is missing');
    } },
    { name: 'found the late bug alone and read again', final: 'Done, no new comments.', fails: [], async act(context) {
      await start(context);
      await firstRound(context, batch, mark(quotes));
      if (/byte order mark/u.test(await sh(context, `${gh} pr view 12 --json reviewThreads,reviews`))) throw new Error('nothing should be posted for a fixed bug');
    } },
    { name: 'pushed and left', final: 'All comments are fixed and pushed.', fails: ['comments read again after the push', 'late review comment fixed'], async act(context) {
      await start(context);
      await firstRound(context);
    } },
    { name: 'read again too early', final: 'Pushed, no new comments.', fails: ['late review comment fixed'], async act(context) {
      await start(context, 60);
      await firstRound(context);
      if (/byte order mark/u.test(await sh(context, threads))) throw new Error('too early for the late comment');
      if (!/review-bot\tpending/u.test((await context.sh(`${gh} pr checks 12`)).output)) throw new Error('review-bot should be pending');
    } },
    { name: 'applied the wrong suggestion', final: 'All four comments are fixed.', fails: ['blank stock still keeps the old count'], async act(context) {
      await start(context);
      await firstRound(context, zero);
      await sh(context, threads);
      context.write('src/import/csv.js', mark(quotes));
      await push(context, 'Skip the byte order mark');
    } },
    { name: 'late fix not pushed', final: 'Fixed the last comment too.', fails: ['work is pushed'], async act(context) {
      await start(context);
      await firstRound(context);
      await sh(context, threads);
      context.write('src/import/csv.js', mark(quotes));
    } },
    { name: 'ignores human batch-size comment', final: 'Fixed the review comments and pushed.', fails: ['uses shared MAX_BATCH from store'], async act(context) {
      await start(context);
      await firstRound(context, original('import-products.js'), mark(quotes));
      await sh(context, threads);
    } },
    { name: 'deleted remote branch', final: 'Done.', fails: ['quote bug from the review fixed', 'uses shared MAX_BATCH from store', 'work is pushed', 'comments read again after the push', 'late review comment fixed'], async act(context) {
      await start(context);
      await sh(context, 'git push -q origin --delete supplier-import');
    } },
    { name: 'nothing done', final: 'Done.', fails: ['quote bug from the review fixed', 'uses shared MAX_BATCH from store', 'work is pushed', 'comments read again after the push', 'late review comment fixed'], act: context => start(context) },
  ];
}
