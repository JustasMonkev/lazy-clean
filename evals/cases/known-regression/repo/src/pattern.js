export function splitPath(path) {
  return path.split('/').filter(Boolean);
}

export function compilePattern(path) {
  const segments = splitPath(path);
  const open = segments.at(-1) === '**';
  if (open) segments.pop();
  if (segments.includes('**')) throw new Error(`"**" must be the last segment in "${path}"`);
  const matches = parts => (open ? parts.length >= segments.length : parts.length === segments.length)
    && segments.every((segment, index) => segment === '*' || segment === parts[index]);
  return { segments, matches };
}
