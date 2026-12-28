// The battery of the machine, asked to the system in TypeScript: IOKit on macOS, UIDevice on iOS, an Intent on Android. A file for each system, with the types of its SDK.
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { readBattery } from "./battery.ts";
import "./app.css";

function told(): string {
  const battery = readBattery();
  if (battery === null) return "There is no battery here.";
  return `${Math.round(battery.level * 100)}%${battery.isCharging ? ", charging" : ""}`;
}
const said = signal("");

export default function App(): UINode {
  said.set(told());
  return (
    <div className="page">
      <div className="title">The battery</div>
      <div id="said" className="said">{said}</div>
      <button id="read" className="action" onClick={() => said.set(told())}>Read again</button>
    </div>
  );
}
