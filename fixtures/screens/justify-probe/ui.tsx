import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
function noop(): void {}
function A(): UINode { return <div className="r">Hi</div>; }
export default function App(): UINode { return <div id="root" onClick={noop}><A /></div>; }
