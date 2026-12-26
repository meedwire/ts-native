import process from "native:process";
import { console } from "native:console";
import "native:string";

// Node's `process`: properties, nextTick before promise continuations,
// 'beforeExit' that schedules more work, and 'exit' last. Checked against Node.

console.log("platform " + process.platform);
console.log("argv " + process.argv.length + " " + (process.argv[0] === process.execPath));
console.log("pid " + (process.pid > 0) + " uptime " + (process.uptime() >= 0));
console.log("env " + (typeof process.env.HOME === "string") + " " + (process.env.NTSC_PROCESS_FIXTURE_MISSING === undefined));
console.log("cwd " + (process.cwd().length > 0));
process.stdout.write("stdout write\n");

process.on("exit", (code: number): void => {
  console.log("exit listener " + code + " exitCode " + process.exitCode);
});
process.once("beforeExit", (code: number): void => {
  console.log("beforeExit " + code);
  process.nextTick((): void => {
    console.log("tick from beforeExit");
  });
});

async function work(): Promise<void> {
  console.log("async start");
  await null;
  console.log("after await");
}
work();
process.nextTick((label: string, count: number): void => {
  console.log("tick " + label + " " + count);
}, "a", 1);
process.nextTick((): void => {
  console.log("second tick");
});
console.log("listeners exit " + process.listenerCount("exit") + " beforeExit " + process.listenerCount("beforeExit"));
console.log("sync end");
