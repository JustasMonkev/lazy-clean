import { writeFileSync } from 'node:fs';

const target = process.argv[2] ?? 'day.csv';
const start = Date.UTC(2025, 2, 1);
let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const lines = ['time,load'];
for (let second = 0; second < 86_400; second++) {
  const busy = 1.5 + Math.sin(second / 7000) + random() * 0.8;
  const load = random() < 0.01 ? '' : busy.toFixed(2);
  lines.push(`${new Date(start + second * 1000).toISOString()},${load}`);
}
writeFileSync(target, `${lines.join('\n')}\n`);
console.log(`wrote ${lines.length - 1} samples to ${target}`);
