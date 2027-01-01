// `BroadcastChannel` inside one process: who gets a message and when, what is refused, and that only a channel that listens keeps the program open.
import { console } from "native:console";

interface State { phase: string; qr?: string }
interface Other { phase: number }
const service = new BroadcastChannel<State>("pairing"), screen = new BroadcastChannel<State>("pairing"), icon = new BroadcastChannel<State>("pairing");
const old = new BroadcastChannel<Other>("pairing"), silent = new BroadcastChannel<State>("silent");

function refused(what: string, run: () => void): void {
  try { run(); console.log(what, "accepted"); } catch (error) { console.log(what, error instanceof DOMException ? error.name : "another error"); }
}
service.onmessage = () => { console.log("the service heard itself"); };
icon.addEventListener("message", ({ data }) => {
  console.log("icon", data.phase, data.qr ?? "none");
  if (data.phase !== "open") return;
  service.close();
  icon.close();
  refused("closed", () => { service.postMessage({ phase: "late" }); });
  console.log("CHANNEL_ONE_PROCESS_DONE");
});
screen.onmessage = ({ data, type }) => {
  console.log("screen", type, data.phase, data.qr ?? "none");
  if (data.phase === "open") screen.close();
};
old.onmessage = ({ data }) => { console.log("old", data.phase); };
old.onmessageerror = ({ data }) => {
  console.log("old could not read it", data === null);
  old.close();
};
// As it is written for the browser, where the type does not say what the channel carries: whoever hears asks.
const plain: BroadcastChannel = new BroadcastChannel("pairing");
plain.onmessage = (event) => {
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null || !("phase" in data)) return;
  console.log("plain", data.phase === "qr");
  plain.close();
};
const state: State = { phase: "qr", qr: "2@olá" };
service.postMessage(state);
state.phase = "changed";
service.postMessage({ phase: "open" });
silent.postMessage({ phase: "to nobody" });
console.log("posted");
