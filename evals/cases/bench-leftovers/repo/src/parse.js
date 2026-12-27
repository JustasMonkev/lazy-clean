export function parseSamples(text) {
  const [header, ...lines] = text.split(/\r?\n/);
  if (header.trim() !== 'time,load') throw new Error('expected the header "time,load"');
  const samples = [];
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const [time, value = ''] = line.split(',');
    const at = Date.parse(time);
    if (Number.isNaN(at)) throw new Error(`line ${index + 2}: bad time "${time}"`);
    const load = value.trim() === '' ? null : Number(value);
    if (Number.isNaN(load)) throw new Error(`line ${index + 2}: bad load "${value}"`);
    samples.push({ at, load });
  }
  return samples.sort((a, b) => a.at - b.at);
}
