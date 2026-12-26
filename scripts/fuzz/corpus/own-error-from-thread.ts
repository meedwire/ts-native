// An error of the program's own class out of a thread. Found by thread seed 14, 2026-12-25; the name was lost and went to the front of the message.
import { console } from "native:console";
import { background, parallel } from "native:threads";
console.log("program own-error-from-thread");
class Refused extends Error { constructor(message: string, readonly at: number) { super(message); this.name = "Refused"; } }
class Plain extends Error {}
function said(error: unknown): string { return error instanceof Error ? error.name + "|" + error.message : "other"; }
async function main(): Promise<void> {
  try { await background(() => { throw new Refused("named", 1); }); } catch (error) { console.log(said(error)); }
  try { await background(() => { throw new Plain("plain"); }); } catch (error) { console.log(said(error)); }
  try { await parallel([1, 2], (one) => { if (one === 2) throw new Refused("in a list", 1); return one; }); } catch (error) { console.log(said(error)); }
}
main().then(() => { console.log("end"); }, () => { console.log("wrong"); });
