import { clearTimeout, setTimeout } from "native:timers";
import { BackgroundService, registerBackground, type ServiceRun } from "@meedwire/native-background";
import { note } from "./note.ts";

/** What the service tells the window, which in a computer is another process. */
export interface Paper { left: number }

/** Goes on until it is taken back: a line each five seconds, and one at the end. It is the only one with the printer, whatever the process. */
export class Printer extends BackgroundService {
  static readonly kind = "connected-device";
  static readonly notification = { title: "Printer connected", text: "The proof of native-background" };
  start({ signal }: ServiceRun) { return navigator.locks.request("printer", { signal }, () => this.#print(signal)); }

  async #print(signal: AbortSignal): Promise<void> {
    const channel = new BroadcastChannel<Paper>("paper");
    let left = 100;
    note("printer on");
    while (!signal.aborted) {
      await new Promise<void>((done) => {
        const timer = setTimeout(done, 5_000);
        signal.addEventListener("abort", () => { clearTimeout(timer); done(); });
      });
      if (signal.aborted) break;
      note("printer beats");
      channel.postMessage({ left: left-- });
    }
    channel.close();
    note("printer off");
  }
}
registerBackground("printer", Printer);
