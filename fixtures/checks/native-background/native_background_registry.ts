// What a service accepts, and what a program that is not an app hears: only an app can be opened by the system.
import { console } from "native:console";
import { background, BackgroundService, registerBackground, type ServiceRun } from "@meedwire/native-background";

class Printer extends BackgroundService {
  static readonly kind = "connected-device";
  static readonly notification = { title: "Printer connected" };
  async start({ signal }: ServiceRun) { console.log("printer", signal.aborted); }
}
class Unknown extends Printer {}

registerBackground("printer", Printer);
async function refused(what: string, run: () => Promise<unknown>): Promise<void> {
  try { await run(); console.log(what, "accepted"); } catch (error) { console.log(what, error instanceof Error ? error.name + ": " + error.message : ""); }
}
async function run(): Promise<void> {
  await refused("twice:", async () => { registerBackground("printer", Printer); });
  await refused("no name:", async () => { registerBackground("", Unknown); });
  await refused("unknown:", () => background.start(Unknown));
  await refused("no app:", () => background.start(Printer));
  console.log("NATIVE_BACKGROUND_REGISTRY_DONE");
}
void run();
