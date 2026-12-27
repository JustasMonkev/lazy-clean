function escapeCell(value) {
  const text = String(value);
  return /[",\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export default function csv(invoices) {
  const rows = [['number', 'client', 'day', 'task', 'hours', 'cents']];
  for (const invoice of invoices) {
    for (const line of invoice.lines) rows.push([invoice.number, invoice.client, line.day, line.task, line.hours, line.cents]);
  }
  return `${rows.map(row => row.map(escapeCell).join(',')).join('\n')}\n`;
}
