// An error that gained fields crosses from a thread with all of them: what it holds is of this side, and stays when the thread forgets it.
import { console } from "native:console";
import { background } from "native:threads";
import "native:string";
function fail(at: number): number {
  // Enough for the thread to collect the errors of the tasks before this one.
  let text = 0;
  for (let i = 0; i < 20_000; i++) text += ("filler of the thread " + i).length;
  throw Object.assign(new Error("no table " + at), { code: "E" + at, length: text, fourth: "4th " + at, fifth: "5th " + at });
}
function described(value: unknown): string {
  return value instanceof Error ? value.name + ": " + value.message + " " + Object.entries(value).map((pair) => pair[0] + "=" + String(pair[1])).join(" ") : "not an error";
}
async function main(): Promise<void> {
  const caught: unknown[] = [];
  for (let at = 0; at < 120; at++) {
    try {
      await background(() => fail(at));
    } catch (error) {
      caught.push(error);
    }
  }
  let same = 0;
  for (let at = 0; at < caught.length; at++) {
    if (described(caught[at]) === "Error: no table " + at + " code=E" + at + " length=508890 fourth=4th " + at + " fifth=5th " + at) same += 1;
  }
  console.log(caught.length, same, described(caught[0]));
}
await main();
