export class Transport {
  log: string;
  closed: boolean;
  constructor() { this.log = ""; this.closed = false; }
  open(ms: number): number { this.log += "T.open "; return ms + 1; }
  describe(): string { return "tcp"; }
  close(): void { this.log += "T.close "; this.closed = true; }
}
