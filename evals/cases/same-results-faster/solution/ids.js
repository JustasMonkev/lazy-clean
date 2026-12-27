export const isBlank = id => id === undefined || id === null || id === '';

export const sameId = (left, right) => !isBlank(left) && !isBlank(right) && left == right;

const groupOf = id => {
  const number = Number(id);
  return Number.isNaN(number) ? String(id) : number;
};

export class IdIndex {
  groups = new Map();

  add(id, position) {
    if (isBlank(id)) return;
    const group = groupOf(id);
    if (!this.groups.has(group)) this.groups.set(group, []);
    this.groups.get(group).push(position);
  }

  find(id, idAt) {
    if (isBlank(id)) return -1;
    return this.groups.get(groupOf(id))?.find(position => sameId(idAt(position), id)) ?? -1;
  }
}
