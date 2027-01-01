// The names of the web come with the package, as in a page: no import, and the file of the worker is compiled into the program.
import { console } from "native:console";

async function refused(what: string, run: () => Promise<unknown>): Promise<void> {
  try { await run(); console.log(what, "accepted"); } catch (error) { console.log(what, error instanceof Error ? error.name + ": " + error.message : ""); }
}
async function run(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  await refused("far:", () => navigator.serviceWorker.register(new URL("https://example.com/sw.js")));
  // Only an app has where to keep that it is registered.
  await refused("no app:", () => navigator.serviceWorker.register(new URL("./service_worker_file.ts", import.meta.url), { type: "module" }));
  console.log("SERVICE_WORKER_DONE");
}
void run();
