import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Shut fields of a date and of a time: as wide as what they show, with the icon at the end. Compared with Chrome by `bun run test:ui-chrome html-date`.
export default function App(): UINode {
  return <div className="page">
    <input id="date" type="date" value="2026-03-15" />
    <input id="empty" type="date" />
    <input id="time" type="time" value="14:05" />
    <input id="off" type="date" value="2026-03-15" disabled />
    <input id="styled" type="date" className="big" />
    <input id="wide" type="time" className="wide" />
    <div id="blocks"><input id="block" type="date" /><input id="flex" type="time" /></div>
    <div id="row"><input id="inline" type="time" /> <span id="after">after</span></div>
  </div>;
}
