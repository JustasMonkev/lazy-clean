const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(value) {
  return String(value).replace(/[&<>"']/gu, character => ENTITIES[character]);
}

function element(name, content, attributes = {}) {
  const pairs = Object.entries(attributes).map(([key, value]) => ` ${key}="${escapeXml(value)}"`).join('');
  return `<${name}${pairs}>${content}</${name}>`;
}

function lineElement(line) {
  return element('line', [
    element('task', escapeXml(line.task)),
    element('hours', line.hours),
    element('cents', line.cents),
  ].join(''), { day: line.day });
}

export function toXml(invoices) {
  const body = invoices.map(invoice => element('invoice', [
    element('client', escapeXml(invoice.client)),
    element('lines', invoice.lines.map(lineElement).join('')),
    element('total', invoice.totalCents),
  ].join(''), { number: invoice.number }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n${element('invoices', body.join(''))}\n`;
}
