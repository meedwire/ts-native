// Um atributo que nao foi escrito nao existe: `id`, `className` e `value` ausentes chegam `undefined`, nunca texto vazio.
import { console } from "native:console";
import { isElement, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";

function said(name: string, node: UINode): void {
  if (!isElement(node)) throw new Error("not an element");
  console.log(name + " id=" + typeof node.props.id + " class=" + typeof node.props.className + " value=" + typeof node.props.value);
}

said("none", <div />);
said("id", <div id="a" />);
said("empty", <input id="" className="" value="" />);
console.log("TS_NATIVE_UI_JSX_MISSING_ATTRIBUTES_DONE");
