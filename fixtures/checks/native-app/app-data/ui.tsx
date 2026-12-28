// Front and back, and the addresses of the app, in a real window: what happens is shown and kept in the store `lab` of the app.
// `lab://quit` ends it.
import { quitApp } from "@meedwire/native-app";
import { isActive, onActiveChange } from "@meedwire/native-app/activity";
import { onLink } from "@meedwire/native-app/links";
import { openStore } from "@meedwire/native-app/storage";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const said = signal("");
let started = false;

function note(what: string): void {
  const store = openStore("lab");
  store.write("log", (store.read("log") ?? "") + what + "\n");
  said.set(store.read("log") ?? "");
}
function start(): void {
  if (started) return;
  started = true;
  note("start active=" + String(isActive()));
  onActiveChange((active: boolean): void => note("active=" + String(active)));
  onLink((address: string): void => {
    note("link " + address);
    if (address.endsWith("//quit")) quitApp();
  });
}

export default function App(): UINode {
  start();
  return <div className="page">{said}</div>;
}
