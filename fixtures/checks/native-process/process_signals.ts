// The signals of the system come to `process.on`, in the loop and with the name and the number; without a listener they do what they always did.
import { console } from "native:console";
import process from "native:process";

import { clearInterval, setInterval, setTimeout } from "native:timers";

const keepAlive = setInterval(() => {}, 1000);
const failed = (work: () => boolean): void => {
  try {
    console.log("kill:", work());
  } catch (error) {
    if (error instanceof Error && "code" in error) console.log("kill:", error.name, error.message, error.code);
  }
};

process.on("SIGTERM", (signal, number) => console.log("1:", signal, number));
process.prependListener("SIGTERM", (signal) => {
  console.log("0:", signal);
  process.nextTick(() => console.log("tick"));
  Promise.resolve().then(() => console.log("promise"));
});
process.once("SIGHUP", (signal, number) => {
  console.log("once:", signal, number, process.listenerCount("SIGHUP"));
  process.on("SIGHUP", (again) => console.log("again:", again));
  process.kill(process.pid, "SIGHUP");
});
const never = (): void => console.log("never");
process.on("SIGUSR2", never);
process.off("SIGUSR2", never);
process.on("SIGWINCH", never);
process.on("SIGUSR1", (signal) => {
  console.log("user:", signal);
  process.removeAllListeners("SIGWINCH");
  // The system ignores this one, and nobody listens to it any more.
  process.kill(process.pid, "SIGWINCH");
  setTimeout(() => {
    clearInterval(keepAlive);
    console.log("end");
  }, 20);
});
process.on("exit", (code) => console.log("exit", code));

failed(() => process.kill(process.pid, 0));
failed(() => process.kill(999999999, 0));
failed(() => process.kill(process.pid, 999));
failed(() => process.kill(1.5));


process.kill(process.pid);
console.log("sent");
setTimeout(() => process.kill(process.pid, "SIGHUP"), 30);
setTimeout(() => process.kill(process.pid, "SIGUSR1"), 90);
