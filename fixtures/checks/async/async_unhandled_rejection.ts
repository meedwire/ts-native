import { console } from "native:console";

// A rejection nobody awaits ends the program with a failure, as in Node.
async function fail(): Promise<void> {
  await 0;
  throw new Error("nobody waits for this");
}

fail();
console.log("ASYNC_UNHANDLED_BEFORE");
