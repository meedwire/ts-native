import { console } from "native:console";
import { isElement } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";

console.log("TS_NATIVE_UI_TEXT_BEFORE");
const tree = <h1 id="title">Olá mundo</h1>;
console.log("TS_NATIVE_UI_TEXT_AFTER");

console.log("TS_NATIVE_UI_TEXT_IS_ELEMENT", isElement(tree));
if (isElement(tree)) {
  console.log("TS_NATIVE_UI_TEXT_NAME", tree.tagName);
  console.log("TS_NATIVE_UI_TEXT_VALUE", tree.children[0]);
  console.log("TS_NATIVE_UI_TEXT_CHILD_COUNT", tree.children.length);
}
console.log("TS_NATIVE_UI_TEXT_BASIC_DONE");
