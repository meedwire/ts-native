// The picker in an app, by hand, since its window is of the system: what came of the last pick, and four places to begin another.
//   bun run scripts/run-example.ts --example=css-look --entry=../../labs/native-file-picker/ui.tsx --id=dev.nativets.lab.filepicker --platform=android
// The same with --platform=macos, or --platform=windows, which leaves a folder to take to a PC.
import { Date } from "native:date";
import { clearInterval, setInterval } from "native:timers";
import { FilePickerError, pickFile, pickFiles, type PickedFile, type PickOptions } from "@meedwire/native-file-picker";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const said = signal("Nothing yet.");

function about(file: PickedFile): string {
  let sum = 0;
  for (const byte of file.bytes) sum = (sum * 31 + byte) % 65521;
  return file.name + " | " + (file.type ?? "no type") + " | " + file.size + " | sum " + sum + " | " + file.base64().slice(0, 12);
}
// The longest time that the page was stopped (on Android, the picker in front of the app) and the longest one after it. Who gives up reads
// nothing: what is left there is the system's.
async function run(name: string, pick: () => Promise<PickedFile[] | null>): Promise<void> {
  let last = Date.now(), longest = 0, after = 0;
  const ticking = setInterval(() => {
    const now = Date.now(), gap = now - last;
    last = now;
    if (gap > longest) {
      longest = gap;
      after = 0;
    } else if (gap > after) after = gap;
  }, 8);
  said.set(name + ": open");
  try {
    const files = await pick();
    clearInterval(ticking);
    said.set(name + ": " + (files === null ? "gave up" : files.map(about).join(" ; ")) + " | stopped " + longest + ", then " + after);
  } catch (error) {
    clearInterval(ticking);
    said.set(name + ": " + (error instanceof FilePickerError ? "error " + error.code : error instanceof Error ? error.message : "?"));
  }
}
async function one(options: PickOptions): Promise<PickedFile[] | null> {
  const file = await pickFile(options);
  return file === null ? null : [file];
}
function Place(props: { name: string; pick: () => Promise<PickedFile[] | null> }): UINode {
  return <button className="place" onClick={() => { run(props.name, props.pick); }}>{props.name}</button>;
}

export default function App(): UINode {
  return (
    <div className="page">
      <div className="said">{said}</div>
      <Place name="picture" pick={() => one({ accept: "images" })} />
      <Place name="certificate" pick={() => one({ accept: [".pfx", ".p12"] })} />
      <Place name="many" pick={() => pickFiles()} />
      <Place name="small" pick={() => one({ maxBytes: 1000 })} />
    </div>
  );
}
