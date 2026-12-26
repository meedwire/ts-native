import { console } from "native:console";
import { setTimeout } from "native:timers";

// The program ends at the end of the turn in which the promise failed, not when there is nothing else to do, and says
// where: the function that failed, not the ones that its error went through.
class NetworkError extends Error {
  constructor(message: string) { super(message); this.name = "NetworkError"; }
}
async function request(): Promise<number> { throw new NetworkError("no network"); }
async function load(): Promise<void> { await request(); }
async function handled(): Promise<void> {
  const late = request();
  try { await late; } catch (error) { console.log("handled", error instanceof Error ? error.message : "?"); }
}

void handled().then(() => { void load(); });
setTimeout(() => { console.log("NOT REACHED"); }, 100);
console.log("sync");
