import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";

// Each name at the top of this file is also at the top of `foods.tsx`, with another value: the compiler has one scope for all of them.
const PREFIX = "drink", STEP = 2;
const ROWS = ["water", "juice"];
let made = 0;
const total = signal(0);
class Line { constructor() { made += STEP; } get text(): string { return `${PREFIX} ${made}`; } }
function add(): void { total.update((before) => before + STEP); }
function label(name: string): string { return `${PREFIX}:${name}`; }

export function Drinks(): UINode {
  const line = new Line();
  return (
    <div>
      {ROWS.map((name) => <div key={name} id={name} className="row" onClick={add}>{label(name)}</div>)}
      <div id="drinks" className="row">{total.get()}</div>
      <div id="drinks-line" className="row">{line.text}</div>
    </div>
  );
}
