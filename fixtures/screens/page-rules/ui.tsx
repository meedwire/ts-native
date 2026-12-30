import { oneNode, signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// The page itself, styled by `html`, `body` and `:root`. Compared with Chrome by `bun run test:ui-chrome page-rules`.
const long = signal(false);
export default function App(): UINode {
  return oneNode([
    <div key="card" className="card" id="more" onClick={() => long.set(!long.get())}>The body gives the font, the color and the gap.</div>,
    <p key="note" className="note">One rem is twelve pixels here.</p>,
    long.get() ? <div key="tall" className="tall">Taller than the window</div> : <div key="foot" className="foot">At the end of the body</div>,
  ]);
}
