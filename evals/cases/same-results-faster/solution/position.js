export class LineTracker {
  constructor(source) {
    this.source = source;
    this.line = 1;
    this.start = 0;
    this.end = source.indexOf('\n');
  }

  locate(offset) {
    while (this.end !== -1 && this.end < offset) {
      this.line += 1;
      this.start = this.end + 1;
      this.end = this.source.indexOf('\n', this.start);
    }
    return { line: this.line, column: offset - this.start + 1 };
  }
}
