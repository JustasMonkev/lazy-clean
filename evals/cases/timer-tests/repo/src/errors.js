export class LedgerError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message, { cause });
    this.name = 'LedgerError';
    this.status = status;
  }
}

export class ExportFailed extends Error {
  constructor(exportId, reason) {
    super(`Export ${exportId} failed: ${reason ?? 'no reason given'}`);
    this.name = 'ExportFailed';
    this.exportId = exportId;
  }
}

export class ExportNotReady extends Error {
  constructor(exportId, tries) {
    super(`Export ${exportId} was still not ready after ${tries} tries`);
    this.name = 'ExportNotReady';
    this.exportId = exportId;
    this.tries = tries;
  }
}
