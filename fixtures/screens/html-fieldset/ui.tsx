import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// A <fieldset> and a <button> as they are born, and a button the page styles. Compared with Chrome by `bun run test:ui-chrome html-fieldset`.
export default function App(): UINode {
  return <div className="page">
    <fieldset id="set"><span id="inside">Inside a fieldset</span></fieldset>
    <button id="button">A button</button> <button id="wide" className="wide">Sized button</button>
    <p id="styled"><button id="own" className="own">Styled by the page</button></p>
  </div>;
}
