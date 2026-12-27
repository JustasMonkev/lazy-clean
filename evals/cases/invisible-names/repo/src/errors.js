export class ValidationError extends Error {
  constructor(code, field) {
    super(`${field}: ${code}`);
    this.name = 'ValidationError';
    this.code = code;
    this.field = field;
  }
}

export class NotFoundError extends Error {
  constructor(id) {
    super(`member ${id} does not exist`);
    this.name = 'NotFoundError';
    this.code = 'member_not_found';
  }
}
