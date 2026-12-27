export const isBlank = id => id === undefined || id === null || id === '';

export const sameId = (left, right) => !isBlank(left) && !isBlank(right) && left == right;
