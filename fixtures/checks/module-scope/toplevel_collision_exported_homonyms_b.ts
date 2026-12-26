export const LIMIT = 31;
function describe(kind: string): string { return "b:" + kind; }
export class Server {
  port: number;
  kind: string;
  constructor(port: number) { this.port = port; this.kind = describe("server"); }
}
export function createServer(port: number): Server { return new Server(port); }
