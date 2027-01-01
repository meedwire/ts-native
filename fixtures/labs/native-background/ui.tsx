// The proof of `native-background` in each system: what is asked here runs later, also with the app closed. See `packages/native-background/README.md`.
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { background } from "@meedwire/native-background";
import { note, notes } from "./note.ts";
import { askPage, leavePage } from "./page.ts";
import { Printer, type Paper } from "./service.ts";

const shown = signal("");

async function ask(): Promise<void> {
  note("asked");
  await askPage();
  await background.start(Printer);
}
async function leave(): Promise<void> {
  await leavePage();
  await background.unregister(Printer);
  note("taken back");
}

// So that a system with nobody to press a button proves it too: the first opening asks, and one after the line `take back` was written gives it back.
const before = notes();
if (before.length === 0) void ask();
else if (before.at(-1) === "take back") void leave();

/** The window hears the service, and does not get the printer while the service has it. Only from the screen: the modules run also in the process of the service. */
function hearPaper(): void {
  new BroadcastChannel<Paper>("paper").addEventListener("message", ({ data }) => {
    void navigator.locks.request("printer", { ifAvailable: true }, (lock) => { note(`heard ${data.left}, the printer is ${lock === null ? "taken" : "free"}`); });
  }, { once: true });
}

const action = { height: 48, padding: 12, marginBottom: 12, backgroundColor: "#e5e7eb" };
export default function App(): UINode {
  hearPaper();
  return (
    <div style={{ display: "flex", flexDirection: "column", padding: 24, paddingTop: 72 }}>
      <button style={action} onClick={() => { void ask(); }}>Ask</button>
      <button style={action} onClick={() => { void leave(); }}>Take back</button>
      <button style={action} onClick={() => { shown.set(notes().slice(-12).join(" · ")); }}>Show</button>
      <div style={{ fontSize: 12 }}>{shown}</div>
    </div>
  );
}
