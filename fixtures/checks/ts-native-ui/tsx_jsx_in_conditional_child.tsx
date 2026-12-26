import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";

const flag = signal(false);

function Spin(props: { label: string }): UINode {
  return <span id="spin">{props.label}</span>;
}

const ternary = (
  <div id="app">
    {flag.get() ? <div id="x" className="on" /> : null}
  </div>
);
const logical = (
  <div id="app">
    {flag.get() && <p id="y">oi</p>}
  </div>
);
const branches = (
  <div id="app">
    {flag.get() ? <span>sim</span> : <Spin label="nao" />}
  </div>
);

console.log("JSX_COND_BUILT", ternary !== undefined, logical !== undefined, branches !== undefined);
console.log("TSX_JSX_IN_CONDITIONAL_CHILD_DONE");
