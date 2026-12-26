import { console } from "native:console";
import { matchesSelector, parseSelector, type SelectorNode } from "@meedwire/ts-native-ui-css";

const root: SelectorNode = {
  tagName: "div",
  id: "app",
  className: "root",
};

const child: SelectorNode = {
  tagName: "h1",
  id: "title",
  className: "title hero",
  ancestorTagName: "div",
  ancestorId: "app",
  ancestorClassName: "root",
  parent: root,
};

const childSelector = parseSelector("#app .title");
const idSelector = parseSelector("h1#title");
const missSelector = parseSelector("span.title");

if (!matchesSelector(childSelector, child)) throw new Error("expected descendant match");
if (!matchesSelector(idSelector, child)) throw new Error("expected id match");
if (matchesSelector(missSelector, child)) throw new Error("unexpected match");
console.log("TS_NATIVE_UI_CSS_SELECTOR_MATCH_BASIC_DONE");
