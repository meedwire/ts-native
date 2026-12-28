/**
 * Pool de workers quentes (`compile-worker.ts`). Cada worker atende um pedido
 * por vez; worker que morre (ou estoura o tempo) devolve `null` e o chamador
 * compila no processo novo, como antes. Um worker novo sobe no próximo pedido.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

const HERE = import.meta.dir;

export interface WarmResult {
  status: number;
  stdout: string;
  stderr: string;
  elapsedMs: number;
}

export interface CompilePoolOptions {
  size: number;
  /** Módulo e função `(argv, io) => status` que o worker carrega uma vez. */
  modulePath: string;
  exportName: string;
  cwd: string;
  timeoutMs: number;
}

interface Worker {
  child: ChildProcess;
  busy: boolean;
  pending: ((result: WarmResult | null) => void) | null;
  stray: string;
}

export class CompilePool {
  private readonly workers: Worker[] = [];
  private readonly queue: Array<() => void> = [];
  private nextId = 0;
  private closed = false;
  /** Pedidos que caíram para o processo novo (worker morreu ou estourou o tempo). */
  fallbacks = 0;
  served = 0;

  constructor(private readonly options: CompilePoolOptions) {}

  private spawnWorker(): Worker {
    const child = spawn(
      "bun",
      [`--preload=${join(HERE, "../../packages/ts-native-compiler/src/reuse/trace-preload.ts")}`, join(HERE, "compile-worker.ts"), this.options.modulePath, this.options.exportName],
      {
        cwd: this.options.cwd,
        env: { ...process.env, NTSC_BUILD_TRACE_WORKER: "1" },
        stdio: ["pipe", "pipe", "pipe", "pipe"],
      },
    );
    const worker: Worker = { child, busy: false, pending: null, stray: "" };
    // Saída solta (fora do io do comando) fica anexada ao pedido em curso.
    child.stdout?.on("data", (chunk) => (worker.stray += String(chunk)));
    child.stderr?.on("data", (chunk) => (worker.stray += String(chunk)));
    createInterface({ input: child.stdio[3] as Readable }).on("line", (line) => {
      const response = JSON.parse(line) as WarmResult & { id: number };
      const settle = worker.pending;
      worker.pending = null;
      worker.busy = false;
      const stray = worker.stray;
      worker.stray = "";
      settle?.({ status: response.status, stdout: response.stdout, stderr: response.stderr + stray, elapsedMs: response.elapsedMs });
      this.queue.shift()?.();
    });
    child.on("exit", () => {
      const index = this.workers.indexOf(worker);
      if (index >= 0) this.workers.splice(index, 1);
      const settle = worker.pending;
      worker.pending = null;
      settle?.(null);
      this.queue.shift()?.();
    });
    this.workers.push(worker);
    return worker;
  }

  private acquire(): Promise<Worker> {
    return new Promise((resolveWorker) => {
      const attempt = (): void => {
        if (this.closed) return;
        const idle = this.workers.find((worker) => !worker.busy);
        if (idle) {
          idle.busy = true;
          resolveWorker(idle);
          return;
        }
        if (this.workers.length < this.options.size) {
          const fresh = this.spawnWorker();
          fresh.busy = true;
          resolveWorker(fresh);
          return;
        }
        this.queue.push(attempt);
      };
      attempt();
    });
  }

  /** `null`: worker morreu ou estourou o tempo; compilar no processo novo. */
  async run(argv: string[], traceOut: string | null): Promise<WarmResult | null> {
    const worker = await this.acquire();
    const id = this.nextId++;
    const result = await new Promise<WarmResult | null>((settle) => {
      const timer = setTimeout(() => {
        worker.pending = null;
        worker.child.kill("SIGKILL");
        settle(null);
      }, this.options.timeoutMs);
      worker.pending = (value) => {
        clearTimeout(timer);
        settle(value);
      };
      worker.child.stdin?.write(`${JSON.stringify({ id, argv, traceOut })}\n`);
    });
    if (result) this.served += 1;
    else this.fallbacks += 1;
    return result;
  }

  close(): void {
    this.closed = true;
    for (const worker of this.workers) worker.child.kill();
    this.workers.length = 0;
  }
}
