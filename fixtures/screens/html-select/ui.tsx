import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// A shut <select>: as wide as its widest option, showing the chosen one. Compared with Chrome by `bun run test:ui-chrome html-select`.
export default function App(): UINode {
  return <div className="page">
    <select id="one"><option value="a">abacate</option><option value="b">banana bem grande</option></select>
    <select id="two" defaultValue="m"><option value="a">abacate</option><option value="m">manga</option></select>
    <select id="off" disabled><option>a</option></select>
    <select id="styled" className="big"><optgroup label="um grupo de frutas"><option>abc</option><option disabled>x</option></optgroup></select>
    <select id="wide" className="wide"><option>abc</option></select>
    <div id="blocks"><select id="block"><option>abacate</option></select><select id="flex"><option>abacate</option></select></div>
    <div id="row"><select id="inline"><option>caju</option></select> <span id="after">after</span></div>
  </div>;
}
