export function createStore(initial = []) {
  const members = new Map(initial.map(member => [member.id, { ...member }]));
  let nextId = Math.max(0, ...members.keys()) + 1;

  return {
    list: () => [...members.values()].map(member => ({ ...member })),
    find: id => (members.has(id) ? { ...members.get(id) } : null),
    hasEmail: email => [...members.values()].some(member => member.email === email),
    insert(fields) {
      const member = { id: nextId++, ...fields };
      members.set(member.id, member);
      return { ...member };
    },
    update(id, fields) {
      Object.assign(members.get(id), fields);
      return { ...members.get(id) };
    },
  };
}
