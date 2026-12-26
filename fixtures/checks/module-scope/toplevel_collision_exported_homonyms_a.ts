export const LIMIT = 11;
function describe(kind: string): string { return "a:" + kind; }
export class Server {
  kind: string;
  constructor() { this.kind = describe("server"); }
}
export function createServer(): Server { return new Server(); }
