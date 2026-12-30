// Um servidor do Realtime Database de mentira: fala o protocolo, anota o que ouviu e faz o que o emulador do Google não faz (calar, recusar, mudar de endereço).
import type { ServerWebSocket } from "bun";

export interface Frame { t: string; d: { r: number; a: string; b: Record<string, unknown>; t: string } }

export class FakeDatabase {
  readonly frames: Frame[] = [];
  readonly raw: string[] = [];
  readonly urls: string[] = [];
  readonly opened: ServerWebSocket<undefined>[] = [];
  /** O que responder a um pedido; `null` não responde. */
  answer: (action: string, body: Record<string, unknown>) => unknown = () => ({ s: "ok", d: "" });
  hello: Record<string, unknown> = { v: "5", h: "", s: "sessao1" };
  mute = false;
  refusing = false;
  private parts: string[] = [];
  private missing = 0;
  private readonly server: { port: number | undefined; stop(close: boolean): unknown };
  constructor() {
    const self = this;
    this.server = Bun.serve({
      port: 0, hostname: "127.0.0.1",
      fetch(request, server) { self.urls.push(request.url); return !self.refusing && server.upgrade(request) ? undefined : new Response("", { status: 400 }); },
      websocket: {
        open(ws) { self.opened.push(ws); if (!self.mute) ws.send(JSON.stringify({ t: "c", d: { t: "h", d: { ts: Date.now() + 5000, ...self.hello } } })); },
        message(ws, data) { self.read(ws, String(data)); },
      },
    });
  }
  get port(): number { return this.server.port ?? 0; }
  get last(): ServerWebSocket<undefined> {
    const ws = this.opened.at(-1);
    if (ws === undefined) throw new Error("ninguém se ligou");
    return ws;
  }
  /** As ações pedidas, na ordem. */
  get actions(): string { return this.frames.filter((frame) => frame.t === "d").map((frame) => frame.d.a).join(); }
  heard(control: string): boolean { return this.frames.some((frame) => frame.t === "c" && frame.d.t === control); }
  send(action: string, body: unknown): void { this.last.send(JSON.stringify({ t: "d", d: { a: action, b: body } })); }
  control(type: string, body: unknown): void { this.last.send(JSON.stringify({ t: "c", d: { t: type, d: body } })); }
  stop(): void { this.server.stop(true); }
  private read(ws: ServerWebSocket<undefined>, text: string): void {
    this.raw.push(text);
    if (this.missing === 0 && /^\d{1,6}$/.test(text)) { this.missing = Number(text); return; }
    if (this.missing > 0) {
      this.parts.push(text);
      if (--this.missing > 0) return;
      text = this.parts.join("");
      this.parts = [];
    }
    const frame: Frame = JSON.parse(text);
    this.frames.push(frame);
    if (frame.t !== "d" || this.mute) return;
    const answer = this.answer(frame.d.a, frame.d.b);
    if (answer !== null) ws.send(JSON.stringify({ t: "d", d: { r: frame.d.r, b: answer } }));
  }
}
