// What `<tag ...>` and `<Component ...>` become.
import { NODE_COMPONENT, NODE_ELEMENT, NODE_FRAGMENT, childrenOf, isDrawing, type UIComponent, type UIComponentNode, type UINode, type UIPropChildren, type UIProps, type UITextValue } from "./nodes.ts";

const NO_PROPS: UIProps = {};

function fixedText(value: UITextValue): string { return typeof value === "string" ? value : typeof value === "number" ? "" + value : ""; }

export function Fragment(props?: { children?: UIPropChildren } | null): UINode { return fragmentOf(props?.children, undefined); }
function fragmentOf(given: UIPropChildren, key: unknown): UINode { return { nodeKind: NODE_FRAGMENT, children: childrenOf(given), given, key }; }
// What the compiler calls for `<Component ... />` (`nativeCompiler.jsxComponentCall` in package.json).
export function jsxComponent<P extends object>(component: UIComponent<P>, props: P, key?: unknown): UIComponentNode {
  return { nodeKind: NODE_COMPONENT, component: component as UIComponent<object>, props, key };
}
export function jsx(type: string, props?: UIProps | null, key?: unknown): UINode;
export function jsx<P extends object>(type: UIComponent<P>, props: P, key?: unknown): UINode;
export function jsx(type: string | UIComponent<object>, props?: UIProps | null, key?: unknown): UINode {
  const own = props ?? NO_PROPS;
  if (typeof type !== "string") return type === Fragment ? fragmentOf(own.children, key) : jsxComponent(type, own, key);
  return {
    nodeKind: NODE_ELEMENT, tagName: type, props: own, children: isDrawing(type) ? [] : childrenOf(own.children), key,
    id: fixedText(own.id), className: fixedText(own.className),
  };
}
export const jsxs = jsx;
