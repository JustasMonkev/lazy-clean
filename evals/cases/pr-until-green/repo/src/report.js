export const toHours = minutes => (minutes / 60).toFixed(2);

const byHours = (a, b) => b.minutes - a.minutes || a.project.localeCompare(b.project);
const byName = (a, b) => a.project.localeCompare(b.project);

export function summarise(entries, sort) {
  const totals = new Map();
  for (const { project, minutes } of entries) {
    totals.set(project, (totals.get(project) ?? 0) + minutes);
  }
  const projects = [...totals].map(([project, minutes]) => ({ project, minutes }));
  return {
    projects: projects.sort(sort === 'name' ? byName : byHours),
    total: entries.reduce((sum, entry) => sum + entry.minutes, 0),
  };
}

export function formatReport({ projects, total }) {
  if (!projects.length) return 'No entries';
  const rows = [...projects, { project: 'total', minutes: total }];
  const width = Math.max(...rows.map(row => row.project.length)) + 4;
  return rows.map(row => `${row.project.padEnd(width)}${toHours(row.minutes)}`).join('\n');
}

export function formatEntries(entries) {
  if (!entries.length) return 'No entries';
  const width = Math.max(...entries.map(entry => entry.project.length)) + 2;
  return entries
    .map(({ day, start, end, project, note }) => `${day}  ${start}-${end}  ${project.padEnd(width)}${note}`.trimEnd())
    .join('\n');
}
