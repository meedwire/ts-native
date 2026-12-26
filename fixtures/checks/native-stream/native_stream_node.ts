// native:stream with Node's state machines: the order of events and callbacks,
// paused/flowing modes, backpressure, half-open duplex, transform, pipe,
// pipeline, finished and destroy. The output is compared with Node.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";
import { Buffer } from "native:buffer";
import process from "native:process";
import { setTimeout } from "native:timers";
import { Duplex, PassThrough, Readable, Transform, Writable, finished, pipeline } from "native:stream";
import type { StreamCallback, TransformCallback } from "native:stream";
import type { BufferEncoding } from "native:buffer";

function show(chunk: unknown): string {
  if (typeof chunk === "string") return "s:" + chunk;
  if (chunk instanceof Buffer) return "b:" + chunk.toString();
  return "o:" + String(chunk);
}

function step1(next: () => void): void {
  // Paused mode: push buffers, read() pulls, 'readable' then 'end'.
  const log: string[] = [];
  const r = new Readable({ read(): void {} });
  r.push("ab");
  r.push("cd");
  r.push(null);
  log.push("len=" + r.readableLength);
  r.on("readable", (): void => {
    let chunk = r.read();
    while (chunk !== null) {
      log.push("read " + show(chunk));
      chunk = r.read();
    }
  });
  r.on("end", (): void => {
    log.push("end ended=" + r.readableEnded);
  });
  r.on("close", (): void => {
    log.push("close destroyed=" + r.destroyed);
    console.log("1 " + log.join(" | "));
    next();
  });
}

function step2(next: () => void): void {
  // Flowing mode with _read producing on demand, setEncoding splitting UTF-8.
  const log: string[] = [];
  const bytes = Buffer.from("olá mundo");
  let sent = 0;
  const r = new Readable({
    highWaterMark: 4,
    read(this: Readable): void {
      if (sent >= bytes.length) {
        this.push(null);
        return;
      }
      const end = sent + 3 > bytes.length ? bytes.length : sent + 3;
      this.push(bytes.subarray(sent, end));
      sent = end;
    },
  });
  r.setEncoding("utf8");
  r.on("data", (chunk: string): void => {
    log.push(JSON.stringify(chunk));
  });
  r.on("end", (): void => {
    console.log("2 " + log.join(",") + " enc=" + r.readableEncoding);
    next();
  });
}

function step3(next: () => void): void {
  // Writable: buffering while a write is pending, drain, finish order, cork.
  const log: string[] = [];
  const pending: StreamCallback[] = [];
  const w = new Writable({
    highWaterMark: 5,
    write(chunk: unknown, encoding: BufferEncoding, callback: StreamCallback): void {
      log.push("write " + show(chunk) + " " + encoding);
      pending.push(callback);
    },
    final(callback: StreamCallback): void {
      log.push("final");
      callback();
    },
  });
  log.push("ret1=" + w.write("abc"));
  log.push("ret2=" + w.write("def"));
  log.push("needDrain=" + w.writableNeedDrain + " len=" + w.writableLength);
  w.on("drain", (): void => {
    log.push("drain");
  });
  w.on("prefinish", (): void => {
    log.push("prefinish");
  });
  w.on("finish", (): void => {
    log.push("finish finished=" + w.writableFinished);
  });
  w.on("close", (): void => {
    console.log("3 " + log.join(" | "));
    next();
  });
  const flush = (): void => {
    const callback = pending.shift();
    if (callback !== undefined) {
      callback();
      process.nextTick(flush);
    } else if (!w.writableEnded) {
      w.cork();
      w.write("x");
      w.write("y");
      log.push("corked=" + w.writableCorked);
      w.end("z", (): void => {
        log.push("end-cb");
      });
      process.nextTick(flush);
    } else if (!w.writableFinished) {
      process.nextTick(flush);
    }
  };
  process.nextTick(flush);
}

function step4(next: () => void): void {
  // Transform upper-casing, flush, then a pipe into a collecting Writable.
  const log: string[] = [];
  const upper = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
      callback(null, chunk.toString().toUpperCase());
    },
    flush(callback: TransformCallback): void {
      callback(null, "!");
    },
  });
  const parts: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding: BufferEncoding, callback: StreamCallback): void {
      parts.push(chunk.toString());
      callback();
    },
  });
  sink.on("pipe", (): void => {
    log.push("pipe");
  });
  sink.on("finish", (): void => {
    log.push("finish " + parts.join("+"));
    console.log("4 " + log.join(" | "));
    next();
  });
  upper.pipe(sink);
  upper.write("ab");
  upper.write("cd");
  upper.end();
}

function step5(next: () => void): void {
  // Duplex: independent sides, allowHalfOpen false ends the writable side at 'end'.
  const log: string[] = [];
  const d = new Duplex({
    allowHalfOpen: false,
    read(): void {},
    write(chunk: unknown, _encoding: BufferEncoding, callback: StreamCallback): void {
      log.push("w " + show(chunk));
      callback();
    },
  });
  d.on("data", (chunk: Buffer): void => {
    log.push("data " + chunk.toString());
  });
  d.on("end", (): void => {
    log.push("end");
  });
  d.on("finish", (): void => {
    log.push("finish");
  });
  d.on("close", (): void => {
    log.push("close");
    console.log("5 " + log.join(" | "));
    next();
  });
  d.write("in");
  d.push("out");
  d.push(null);
}

function step6(next: () => void): void {
  // pipeline + finished; an error in the middle destroys the chain.
  const source = new Readable({ read(): void {} });
  const through = new PassThrough();
  const chunks: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding: BufferEncoding, callback: StreamCallback): void {
      chunks.push(chunk.toString());
      callback();
    },
  });
  pipeline(source, through, sink, (error?: Error | null): void => {
    console.log("6 ok error=" + (error === undefined || error === null ? "none" : error.message) + " " + chunks.join(""));
    const broken = new Readable({ read(): void {} });
    const target = new PassThrough();
    finished(target, (failure?: Error | null): void => {
      console.log("6 finished " + (failure === undefined || failure === null ? "none" : failure.message) + " destroyed=" + target.destroyed);
      next();
    });
    target.on("error", (): void => {});
    broken.pipe(target);
    target.destroy(new Error("boom"));
  });
  source.push("x");
  source.push("y");
  source.push(null);
}

function step7(next: () => void): void {
  // Errors: write after end, push after EOF, destroy with error.
  const log: string[] = [];
  const w = new Writable({
    write(_chunk: unknown, _encoding: BufferEncoding, callback: StreamCallback): void {
      callback();
    },
  });
  w.on("error", (error: Error): void => {
    log.push("w error " + (error as Error & { code?: string }).code);
  });
  w.end();
  w.write("late", (error?: Error | null): void => {
    log.push("write cb " + (error === undefined || error === null ? "none" : (error as Error & { code?: string }).code));
  });
  const r = new Readable({ read(): void {} });
  r.on("error", (error: Error): void => {
    log.push("r error " + (error as Error & { code?: string }).code);
  });
  r.push(null);
  r.push("late");
  const d = new Readable({ read(): void {} });
  d.on("error", (error: Error): void => {
    log.push("d error " + error.message);
  });
  d.on("close", (): void => {
    log.push("d close errored=" + (d.errored !== null));
    setTimeout((): void => {
      console.log("7 " + log.join(" | "));
      next();
    }, 0);
  });
  d.destroy(new Error("bad"));
}

function step8(): void {
  // Object mode and unshift.
  const r = new Readable({ objectMode: true, read(): void {} });
  r.push(1);
  r.push({ k: 2 });
  r.push("three");
  const first = r.read();
  r.unshift(first);
  const out: string[] = [];
  let item = r.read();
  while (item !== null) {
    out.push(typeof item === "object" ? JSON.stringify(item) : String(item));
    item = r.read();
  }
  console.log("8 " + out.join(",") + " objectMode=" + r.readableObjectMode + " hwm=" + r.readableHighWaterMark);
}

class Collector extends Writable {
  parts: string[];
  batches: number[];
  constructor() {
    super({ highWaterMark: 64 });
    this.parts = [];
    this.batches = [];
  }
  _write(chunk: Buffer, _encoding: BufferEncoding, callback: StreamCallback): void {
    this.parts.push("w:" + chunk.toString());
    callback();
  }
  _writev(chunks: { chunk: Buffer; encoding: BufferEncoding }[], callback: StreamCallback): void {
    this.batches.push(chunks.length);
    for (const entry of chunks) this.parts.push("v:" + entry.chunk.toString());
    callback();
  }
  _final(callback: StreamCallback): void {
    this.parts.push("final");
    callback();
  }
}

class Counter extends Readable {
  next: number;
  constructor() {
    super({ encoding: "utf8" });
    this.next = 1;
  }
  _read(): void {
    if (this.next > 3) this.push(null);
    else this.push(String(this.next++));
  }
}

class Doubler extends Transform {
  _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    const text = chunk.toString();
    callback(null, text + text);
  }
  _flush(callback: TransformCallback): void {
    this.push("<end>");
    callback();
  }
}

function step9(): void {
  // Subclasses: _write/_writev/_final, _read, _transform/_flush as methods.
  const collector = new Collector();
  collector.write("a");
  collector.cork();
  collector.write("b");
  collector.write("c");
  process.nextTick((): void => {
    collector.uncork();
    collector.end("d");
  });
  collector.on("finish", (): void => {
    console.log("9 " + collector.parts.join(",") + " batches=" + collector.batches.join(","));
    const out: string[] = [];
    const doubler = new Doubler();
    doubler.setEncoding("utf8");
    doubler.on("data", (chunk: string): void => {
      out.push(chunk);
    });
    doubler.on("end", (): void => {
      console.log("9 " + out.join("|"));
    });
    new Counter().pipe(doubler);
  });
}

step1((): void => {
  step2((): void => {
    step3((): void => {
      step4((): void => {
        step5((): void => {
          step6((): void => {
            step7((): void => {
              step8();
              step9();
            });
          });
        });
      });
    });
  });
});
