const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = text => text.replace(/[&<>"']/g, char => ENTITIES[char]);

export function membersPage(members) {
  const rows = members
    .toSorted((left, right) => left.name.localeCompare(right.name))
    .map(({ id, name }) => `      <tr><td><a href="/members/${id}"><bdi>${escape(name)}</bdi></a></td></tr>`);
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Members</title></head>
  <body>
    <h1>Members (${members.length})</h1>
    <table>
${rows.join('\n')}
    </table>
  </body>
</html>
`;
}
