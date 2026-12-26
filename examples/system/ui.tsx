// What an app asks of the system besides a window: the same code on macOS, Windows and Android.
import { openLink, quitApp } from "@meedwire/native-app";
import { readClipboard, writeClipboard } from "@meedwire/native-clipboard";
import { readSecret, removeSecret, writeSecret } from "@meedwire/native-secrets";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const SERVICE = "dev.tsnative.example.system", ACCOUNT = "note";
const note = signal(""), said = signal("Write a note and keep it: only this app reads it again.");

function tell(run: () => string): void {
  try { said.set(run()); } catch (error) { said.set(error instanceof Error ? error.message : "It did not work."); }
}
function Action(props: { id: string; name: string; run: () => string }): UINode {
  return <button id={props.id} className="action" onClick={() => tell(props.run)}>{props.name}</button>;
}

export default function App(): UINode {
  return (
    <div className="page">
      <div className="title">The system</div>
      <input id="note" className="note" value={note} placeholder="A note" onInput={(event) => note.set(event.value ?? "")} />
      <div className="actions">
        <Action id="keep" name="Keep" run={() => { writeSecret(SERVICE, ACCOUNT, note.get()); return "Kept."; }} />
        <Action id="read" name="Read" run={() => { const kept = readSecret(SERVICE, ACCOUNT); return kept === undefined ? "Nothing is kept." : "Kept: " + kept; }} />
        <Action id="forget" name="Forget" run={() => (removeSecret(SERVICE, ACCOUNT) ? "Forgotten." : "There was nothing to forget.")} />
        <Action id="copy" name="Copy" run={() => (writeClipboard(note.get(), { secret: true }) ? "Copied, and kept out of the histories." : "The system did not take it.")} />
        <Action id="paste" name="Paste" run={() => { const text = readClipboard(); note.set(text); return text === "" ? "The clipboard has no text." : "Pasted."; }} />
        <Action id="open" name="Open a page" run={() => { openLink("https://www.typescriptlang.org"); return "Opened."; }} />
        <Action id="quit" name="Quit" run={() => { quitApp(); return "Bye."; }} />
      </div>
      <div id="said" className="said">{said}</div>
    </div>
  );
}
