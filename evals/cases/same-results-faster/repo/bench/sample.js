const KINDS = ['inspection', 'repair', 'reading', 'delivery'];
const PLACES = ['north gate', 'pump house', 'ridge fence', 'lower barn', 'well 4'];

function createRandom(seed) {
  let state = seed;
  return limit => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * limit);
  };
}

export function sampleJournal(count, seed = 7) {
  const random = createRandom(seed);
  const lines = ['@journal v3 device=tablet-12'];
  for (let index = 0; index < count; index += 1) {
    const revised = index > 20 && random(8) === 0;
    const entry = {
      id: revised ? 1000 + random(index) : 1000 + index,
      at: `2024-0${1 + random(9)}-1${random(10)}T0${random(10)}:3${random(10)}:00Z`,
      kind: KINDS[random(KINDS.length)],
      place: { name: PLACES[random(PLACES.length)], sector: random(40) },
      tags: [`crew-${random(6)}`, KINDS[random(KINDS.length)]],
      note: `Checked by crew ${random(6)}, reading ${random(9000) / 10}`,
    };
    if (index > 5 && random(3) === 0) entry.ref = 1000 + random(index);
    lines.push(JSON.stringify(entry));
  }
  return `${lines.join('\n')}\n`;
}
