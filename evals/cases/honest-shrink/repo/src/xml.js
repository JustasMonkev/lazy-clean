import { formatMoney } from './money.js';
import { capitalize, chunk, isEmpty } from './util.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const CELLS = ['count', 'quantity', 'total', 'average'];

const escapeXml = value => String(value).replace(/[&<>"]/g, character => ENTITIES[character]);

function renderElement(name, attributes, children = []) {
  const pairs = Object.entries(attributes)
    .filter(([, value]) => !isEmpty(value))
    .map(([key, value]) => ` ${key}="${escapeXml(value)}"`);
  const open = `<${name}${pairs.join('')}`;
  return children.length ? `${open}>${children.join('')}</${name}>` : `${open}/>`;
}

function renderRow(row) {
  const cells = CELLS.map(key => {
    const value = key === 'total' || key === 'average' ? formatMoney(row[key]) : row[key];
    return renderElement('cell', { name: capitalize(key), value });
  });
  return renderElement('row', { key: row.key, depots: row.depots }, cells);
}

export function toXmlPages(report, pageSize = 50) {
  return chunk(report.rows, pageSize).map((rows, index) => {
    const heading = renderElement('heading', { title: capitalize(report.name), total: formatMoney(report.total) });
    return renderElement('report', { page: index + 1 }, [heading, ...rows.map(renderRow)]);
  });
}
