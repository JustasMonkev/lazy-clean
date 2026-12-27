export function isEmpty(value) {
  return value === undefined || value === null || value === '';
}

export function padLeft(text, width) {
  let result = String(text);
  while (result.length < width) result = ` ${result}`;
  return result;
}

export function padRight(text, width) {
  let result = String(text);
  while (result.length < width) result = `${result} `;
  return result;
}

export function padZero(number) {
  return number < 10 ? `0${number}` : String(number);
}

export function unique(values) {
  const result = [];
  for (const value of values) {
    if (!result.includes(value)) result.push(value);
  }
  return result;
}

export function sum(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function chunk(values, size) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

export function capitalize(text) {
  return isEmpty(text) ? '' : text[0].toUpperCase() + text.slice(1);
}
