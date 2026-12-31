import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// A <datalist> takes no room and draws nothing, and the fields that name it are fields like the others. Its popup is native in Chrome: what it does
// is held by `select.test.ts`. Compared with Chrome by `bun run test:ui-chrome html-datalist`.
export default function App(): UINode {
  return <div className="page">
    <input id="plain" />
    <input id="listed" list="names" />
    <datalist id="names">
      <option value="ana">Ana Maria</option>
      <option>bento</option>
      <option value="caio" label="Caio Silva" />
    </datalist>
    <div id="after">depois</div>
    <input id="filled" list="names" defaultValue="an" />
  </div>;
}
