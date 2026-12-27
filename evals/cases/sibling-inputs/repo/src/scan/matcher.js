const NOTHING = { type: 'none', value: '' };

export function createMatcher(onImport) {
  let recent = [NOTHING, NOTHING, NOTHING];

  function specifierKind() {
    const [third, second, first] = recent;
    if (first.type === 'word' && first.value === 'from') return second.value === '.' ? null : 'static';
    if (first.type === 'word' && first.value === 'import') return 'static';
    if (first.value !== '(' || second.type !== 'word' || third.value === '.') return null;
    if (second.value === 'import') return 'dynamic';
    if (second.value === 'require') return 'require';
    return null;
  }

  return {
    push(type, value, line) {
      if (type === 'string') {
        const kind = specifierKind();
        if (kind && value) onImport({ specifier: value, kind, line });
      }
      recent = [recent[1], recent[2], { type, value }];
    },
  };
}
