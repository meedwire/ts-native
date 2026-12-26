// ReadableStream: its reader and controller, `for await`, cancelling, tee, and streams as bodies, compared with Node.
import { console } from "native:console";
import "native:string";
import { setTimeout } from "native:timers";

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);

async function failure(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    console.log(what, "no error");
  } catch (error) {
    console.log(what, error instanceof Error ? error.name : error);
  }
}

function count(limit: number, log: string[]): ReadableStream<number> {
  let next = 0;
  return new ReadableStream<number>({
    start: (controller) => { log.push(`start ${controller.desiredSize}`); },
    pull: (controller) => {
      next += 1;
      log.push(`pull ${next}`);
      controller.enqueue(next);
      if (next === limit) controller.close();
    },
    cancel: (reason) => { log.push(`cancel ${reason}`); },
  });
}

async function firstAbove(stream: ReadableStream<number>, limit: number): Promise<number> {
  for await (const value of stream) {
    if (value > limit) return value;
  }
  return -1;
}

async function main(): Promise<void> {
  const log: string[] = [];
  const stream = count(3, log);
  console.log(stream.locked);
  const reader = stream.getReader();
  console.log(stream.locked);
  let step = await reader.read();
  while (!step.done) {
    console.log("read", step.value);
    step = await reader.read();
  }
  console.log(step.value === undefined, (await reader.closed) === undefined, log.join());
  await failure("second reader", async () => stream.getReader());
  reader.releaseLock();
  await failure("released", () => reader.read());
  console.log(stream.locked, (await stream.getReader().read()).done);

  const walked: string[] = [];
  const all = count(3, walked);
  let sum = 0;
  for await (const value of all) sum += value;
  console.log(sum, all.locked, walked.join());

  const left: string[] = [];
  const early = count(9, left);
  for await (const value of early) if (value === 2) break;
  console.log(early.locked, left[left.length - 1]);
  const returned: string[] = [];
  console.log(await firstAbove(count(9, returned), 2), returned[returned.length - 1]);
  const thrown: string[] = [];
  await failure("throw in the loop", async () => {
    for await (const value of count(9, thrown)) throw new RangeError(`${value}`);
  });
  console.log(thrown[thrown.length - 1]);
  const labels: string[] = [];
  outer: for (const name of ["a", "b"]) {
    inner: for await (const value of count(4, [])) {
      if (value === 2) continue inner;
      if (value === 3) continue outer;
      labels.push(`${name}${value}`);
    }
  }
  console.log(labels.join());
  const closures: Array<() => number> = [];
  for await (const value of count(3, [])) closures.push(() => value);
  console.log(closures.map((read) => read()).join());

  const failing = new ReadableStream<number>({
    start: (controller) => {
      controller.enqueue(1);
      controller.error(new RangeError("broke"));
    },
  });
  await failure("error", async () => { for await (const value of failing) console.log("never", value); });
  await failure("pull rejects", () => new ReadableStream<number>({ pull: () => Promise.reject(new SyntaxError("x")) }).getReader().read());
  const waiting = new ReadableStream<number>({}).getReader();
  setTimeout(() => waiting.releaseLock(), 5);
  await failure("released while waiting", () => waiting.read());
  const sized = new ReadableStream<string>({
    start: (controller) => {
      controller.enqueue("abc");
      console.log("room", controller.desiredSize);
      controller.enqueue("defgh");
      console.log("room", controller.desiredSize);
      controller.close();
    },
  }, { highWaterMark: 5, size: (chunk) => chunk.length });
  const [one, two] = sized.tee();
  console.log(sized.locked, (await one.getReader().read()).value, (await two.getReader().read()).value);
  const cancelled: string[] = [];
  const dropped = count(5, cancelled);
  await dropped.cancel("why");
  console.log(cancelled.join(), (await dropped.getReader().read()).done);

  const response = new Response("olá mundo");
  const body = response.body;
  if (body !== null) {
    console.log(response.bodyUsed, body.locked, body === response.body);
    for await (const chunk of body) console.log("chunk", text(chunk));
  }
  console.log(response.bodyUsed);
  await failure("used", () => response.text());
  console.log(new Response().body === null);
  const locked = new Response("a");
  locked.body?.getReader();
  await failure("locked", () => locked.text());

  const parts = ["um ", "dois ", "três"];
  const made = (): ReadableStream<Uint8Array> => {
    let at = 0;
    return new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (at === parts.length) controller.close();
        else controller.enqueue(bytes(parts[at++]!));
      },
    });
  };
  console.log(await new Response(made()).text());
  const twice = new Response(made());
  const copy = twice.clone();
  console.log(await copy.text(), "/", await twice.text(), twice.bodyUsed);
  await failure("no duplex", async () => new Request("http://a/", { method: "POST", body: made() }));
  console.log(await new Request("http://a/", { method: "POST", body: made(), duplex: "half" }).text());
  let slices = "";
  for await (const chunk of new Blob(["blob ", "inteiro"]).stream()) slices += text(chunk);
  console.log(slices);
}
void main();
