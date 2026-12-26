import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";

// The names of `drinks.tsx`, with other values.
const PREFIX = "food", STEP = 50;
const ROWS = ["bread", "rice", "soup"];
let made = 1000;
const total = signal(7);
class Line { constructor() { made += STEP; } get text(): string { return `${PREFIX} ${made}`; } }
function add(): void { total.update((before) => before + STEP); }
function label(name: string): string { return `${name} (${PREFIX})`; }

export function Foods(): UINode {
  const line = new Line();
  return (
    <div>
      {ROWS.map((name) => <div key={name} id={name} className="row" onClick={add}>{label(name)}</div>)}
      <div id="foods" className="row">{total.get()}</div>
      <div id="foods-line" className="row">{line.text}</div>
    </div>
  );
}
