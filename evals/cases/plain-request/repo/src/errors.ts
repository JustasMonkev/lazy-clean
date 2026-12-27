export class StockApiError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(status: number, path: string, message: string) {
    super(`${path} answered ${status}: ${message}`);
    this.name = 'StockApiError';
    this.status = status;
    this.path = path;
  }
}
