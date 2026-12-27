const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

const escape = text => String(text).replace(/[&<>"]/gu, character => ENTITIES[character]);

function item(entry, settings, money) {
  const allergens = settings.showAllergens && entry.allergens.length ? ` <small>${escape(entry.allergens.join(', '))}</small>` : '';
  return `<li><span>${escape(entry.name)}${allergens}</span><span>${money.format(entry.price)}</span></li>`;
}

export function buildPage(menu, settings) {
  const money = new Intl.NumberFormat('en-IE', { style: 'currency', currency: settings.currency });
  const sections = menu.map(group =>
    `<section><h2>${escape(group.section)}</h2><ul>${group.items.map(entry => item(entry, settings, money)).join('')}</ul></section>`);
  return `<!doctype html>
<html lang="en" data-theme="${settings.theme}">
<meta charset="utf-8">
<title>${escape(settings.title)}</title>
<link rel="stylesheet" href="/board.css">
<body style="--columns: ${settings.columns}">
<h1>${escape(settings.title)}</h1>
<main>${sections.join('')}</main>
<script>new EventSource('/changes').addEventListener('menu', () => location.reload());</script>
</body>
</html>
`;
}
