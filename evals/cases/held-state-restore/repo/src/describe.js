export function describeTab(tab) {
  const parts = [
    tab.title === '' ? `#${tab.id}` : `#${tab.id} ${tab.title}`,
    tab.level,
    tab.line === null ? 'end' : `line ${tab.line + 1}`,
    tab.limit === null ? 'whole log' : `last ${tab.limit} lines`,
  ];
  if (tab.filter !== '') parts.push(`"${tab.filter}" with ${tab.context} around`);
  if (!tab.wrap) parts.push('no wrap');
  if (!tab.follow) parts.push('paused');
  return parts.join(', ');
}
