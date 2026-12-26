import { console } from "native:console";
import { attributeText, isElement, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";

// An attribute's expression runs once per element, as in any JSX: `className`, `id` and `value` used to be
// written to three places of the call, each place running the expression again.

let runs = 0;
function name(text: string): string {
  runs += 1;
  return text + "-made";
}

function show(what: string, node: UINode): void {
  console.log(what + ": runs=" + runs);
  runs = 0;
  if (isElement(node)) console.log("  class=" + node.className + " id=" + node.id + " value=" + attributeText(node, "value"));
}

show("class", <div className={name("class")} />);
show("id", <div id={name("id")} />);
show("value", <input value={name("value")} />);
show("all", <div className={name("class")} id={name("id")} value={name("value")} />);
show("child", <div className={name("class")}><span className={name("inner")}>text</span></div>);
const missing: string | undefined = undefined;
show("missing", <div className={missing} id="fixed" />);
console.log("DONE");
