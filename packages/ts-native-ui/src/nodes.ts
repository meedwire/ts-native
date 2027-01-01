// What JSX makes. A node keeps what the app wrote, as it wrote it: the page reads the attributes it needs when it composes the
// element, and what it draws lives in the tables of the engine, not here.
import type {
  UIAnimationEventHandler, UICheckedEventHandler, UIEventHandler, UIFieldEvent, UIFieldEventHandler, UIFieldTarget, UIImageEventHandler, UILayoutEventHandler, UIPointerInputHandler, UIScrollEventHandler, UICloseHandler, UIToggleHandler, UITransitionEventHandler,
} from "./events.ts";
import type { InlineStyle } from "./inline-style.ts";
import { newOwnerScope, runOwned, type OwnedRun, type OwnerScope, type Signal } from "./signals.ts";

export const NODE_ELEMENT = 1, NODE_FRAGMENT = 2, NODE_COMPONENT = 3, NODE_LIST = 4, NODE_SIGNAL = 5;

export interface UIElement {
  nodeKind: number;
  tagName: string;
  props: UIProps;
  children: UINode[];
  key: unknown;
  // Their texts; "" while they come from a signal.
  id: string;
  className: string;
}
// GIVEN: its children as the app wrote them, with what takes no place.
export interface UIFragment { nodeKind: number; children: UINode[]; given: UIPropChildren; key: unknown }
// `<Component ... />`: it runs when the page gets to it, and again by itself when a signal it read changes.
export interface UIComponentNode { nodeKind: number; component: UIComponent<object>; props: object; key: unknown }
// What a list gives the page: the id of what scrolls it, the keys of its rows, a height for the ones nobody measured (px), and the
// node of one, a component.
export interface UIListContent extends UIElement {
  scrollOwner: string;
  rowKeys: string[];
  rowEstimate: number;
  rowNode: (index: number) => UINode;
}
export type UINode = UIElement | UIFragment | UIComponentNode | string | number | Signal<unknown>;
export type UIComponent<P> = (props: P) => UIPropChildren;

export type UITextValue = string | number | boolean | null | undefined | Signal<unknown>;
export type UIPropChildren = UINode | null | undefined | boolean | UIPropChildren[];

// What an element that is a component of the system does to it (`native.ts`). A view is its address in the system. ABOUT is the same in
// those of the same component.
export interface NativeMount { about: object; props: object; create: () => number; update: (view: number) => void; destroy: (view: number) => void }

// Every attribute of every element. Those of one kind of element are in jsx-types.ts, for who writes the app.
export interface UIProps {
  children?: UIPropChildren;
  id?: UITextValue;
  className?: UITextValue;
  value?: UITextValue;
  placeholder?: UITextValue;
  style?: InlineStyle;
  type?: UITextValue;
  name?: UITextValue;
  htmlFor?: UITextValue;
  list?: UITextValue;
  start?: UITextValue;
  reversed?: UITextValue;
  href?: UITextValue;
  title?: UITextValue;
  dateTime?: UITextValue;
  checked?: UITextValue;
  defaultChecked?: UITextValue;
  disabled?: UITextValue;
  readOnly?: UITextValue;
  autoFocus?: UITextValue;
  hidden?: UITextValue;
  open?: UITextValue;
  modal?: UITextValue;
  closedBy?: UITextValue;
  onToggle?: UIToggleHandler;
  onClose?: UICloseHandler;
  min?: UITextValue;
  step?: UITextValue;
  max?: UITextValue;
  low?: UITextValue;
  high?: UITextValue;
  optimum?: UITextValue;
  tabIndex?: UITextValue;
  maxLength?: UITextValue;
  inputMode?: UITextValue;
  enterKeyHint?: UITextValue;
  autoCapitalize?: UITextValue;
  autoComplete?: UITextValue;
  autoCorrect?: UITextValue;
  spellCheck?: UITextValue;
  defaultValue?: UITextValue;
  rows?: UITextValue;
  colSpan?: UITextValue;
  rowSpan?: UITextValue;
  span?: UITextValue;
  cols?: UITextValue;
  src?: UITextValue;
  srcSet?: UITextValue;
  srcset?: UITextValue;
  alt?: UITextValue;
  media?: UITextValue;
  width?: UITextValue;
  height?: UITextValue;
  sizes?: UITextValue;
  loading?: UITextValue;
  decoding?: UITextValue;
  crossOrigin?: UITextValue;
  crossorigin?: UITextValue;
  referrerPolicy?: UITextValue;
  referrerpolicy?: UITextValue;
  fetchPriority?: UITextValue;
  fetchpriority?: UITextValue;
  // De <option> e <optgroup>.
  label?: UITextValue;
  selected?: UITextValue;
  xmlns?: UITextValue;
  d?: UITextValue;
  x?: UITextValue;
  y?: UITextValue;
  cx?: UITextValue;
  cy?: UITextValue;
  r?: UITextValue;
  rx?: UITextValue;
  ry?: UITextValue;
  x1?: UITextValue;
  y1?: UITextValue;
  x2?: UITextValue;
  y2?: UITextValue;
  points?: UITextValue;
  fill?: UITextValue;
  stroke?: UITextValue;
  strokeWidth?: UITextValue;
  strokeLinecap?: UITextValue;
  strokeLinejoin?: UITextValue;
  strokeMiterlimit?: UITextValue;
  fillRule?: UITextValue;
  opacity?: UITextValue;
  fillOpacity?: UITextValue;
  strokeOpacity?: UITextValue;
  strokeDasharray?: UITextValue;
  strokeDashoffset?: UITextValue;
  pathLength?: UITextValue;
  "stroke-dasharray"?: UITextValue;
  "stroke-dashoffset"?: UITextValue;
  "stroke-width"?: UITextValue;
  "stroke-linecap"?: UITextValue;
  "stroke-linejoin"?: UITextValue;
  "stroke-miterlimit"?: UITextValue;
  "fill-rule"?: UITextValue;
  "fill-opacity"?: UITextValue;
  "stroke-opacity"?: UITextValue;
  transform?: UITextValue;
  viewBox?: UITextValue;
  preserveAspectRatio?: UITextValue;
  onClick?: UIEventHandler;
  onPress?: UIEventHandler;
  onPointerDown?: UIPointerInputHandler;
  onPointerMove?: UIPointerInputHandler;
  onPointerUp?: UIPointerInputHandler;
  onPointerCancel?: UIPointerInputHandler;
  onScroll?: UIScrollEventHandler;
  onLayout?: UILayoutEventHandler;
  onInput?: UIEventHandler | UICheckedEventHandler;
  onChange?: UIEventHandler | UICheckedEventHandler;
  onFocus?: UIEventHandler;
  onBlur?: UIEventHandler;
  onSubmit?: UIEventHandler;
  onLoad?: UIImageEventHandler;
  onError?: UIImageEventHandler;
  leaveClassName?: UITextValue;
  mount?: NativeMount;
  onTransitionRun?: UITransitionEventHandler;
  onTransitionStart?: UITransitionEventHandler;
  onTransitionEnd?: UITransitionEventHandler;
  onTransitionCancel?: UITransitionEventHandler;
  onAnimationStart?: UIAnimationEventHandler;
  onAnimationIteration?: UIAnimationEventHandler;
  onAnimationEnd?: UIAnimationEventHandler;
  onAnimationCancel?: UIAnimationEventHandler;
}
type UITextName = { [K in keyof UIProps]-?: UITextValue extends UIProps[K] ? K : never }[keyof UIProps];

function kindOfNode(node: UIPropChildren): number {
  return typeof node !== "object" || node === null || Array.isArray(node) ? 0 : node.nodeKind;
}
export function isElement(node: UINode): node is UIElement { const kind = kindOfNode(node); return kind === NODE_ELEMENT || kind === NODE_LIST; }
export function isFragment(node: UINode): node is UIFragment { return kindOfNode(node) === NODE_FRAGMENT; }
export function isComponentNode(node: UINode): node is UIComponentNode { return kindOfNode(node) === NODE_COMPONENT; }
export function isListContent(node: UIElement): node is UIListContent { return node.nodeKind === NODE_LIST; }
export function isSignal(value: UIPropChildren): value is Signal<unknown> { return kindOfNode(value) === NODE_SIGNAL; }

// What a signal holds now, or the value itself. A signal that holds another gives what is in that one.
export function valueNow(value: unknown): unknown {
  let now = value;
  while (isSignalValue(now)) now = now.get();
  return now;
}
function isSignalValue(value: unknown): value is Signal<unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "nodeKind" in value && value.nodeKind === NODE_SIGNAL;
}
export function textOf(value: unknown): string {
  const now = valueNow(value);
  return typeof now === "string" ? now : typeof now === "number" ? "" + now : "";
}
export function attributeText(e: UIElement, name: UITextName): string { return textOf(e.props[name]); }
// An attribute that is there or not. Only `false`, "false" and "0" are not there.
export function attributeOn(e: UIElement, name: UITextName): boolean {
  const now = valueNow(e.props[name]);
  return now !== undefined && now !== null && now !== false && now !== "false" && now !== "0" && now !== 0;
}

// What is inside a node: nothing for null, undefined and booleans, and one list for lists in lists.
export function childrenOf(value: UIPropChildren): UINode[] {
  const out: UINode[] = [];
  addChildren(out, value);
  return out;
}
function addChildren(out: UINode[], value: UIPropChildren): void {
  if (value === null || value === undefined || typeof value === "boolean") return;
  if (Array.isArray(value)) { for (const one of value) addChildren(out, one); return; }
  if (typeof value === "string" || typeof value === "number" || kindOfNode(value) > 0) { out.push(value); return; }
  throw new Error("[ts-native-ui] an object that is not an element cannot be inside another");
}
// What a component or a signal gives, as one node.
export function oneNode(value: UIPropChildren): UINode {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (!Array.isArray(value)) return value;
  return { nodeKind: NODE_FRAGMENT, children: childrenOf(value), given: value, key: undefined };
}
export function nodeFromSignal(source: Signal<unknown>): UINode {
  const now = source.get();
  if (isContent(now)) return oneNode(now);
  throw new Error("[ts-native-ui] a signal inside an element holds an object that is not one");
}
function isContent(value: unknown): value is UIPropChildren { return typeof value === "object" && value !== null ? Array.isArray(value) || "nodeKind" in value : typeof value !== "function"; }

export function runComponent(node: UIComponentNode, scope: OwnerScope): OwnedRun<UINode> {
  return runOwned((): UINode => oneNode(node.component(node.props)), scope);
}
// The same component with the same attributes, one by one.
export function sameComponent(a: UIComponentNode, b: UIComponentNode): boolean { return a.component === b.component && a.key === b.key && sameProps(a.props, b.props); }
export function sameProps(a: object, b: object): boolean {
  if (a === b) return true;
  const names = Object.keys(a), others = Object.keys(b);
  if (names.length !== others.length) return false;
  const values: unknown[] = Object.values(a), against: unknown[] = Object.values(b);
  for (let i = 0; i < names.length; i++) if (names[i] !== others[i] || values[i] !== against[i]) return false;
  return true;
}

// 1 = checkbox, 2 = radio, 3 = label, 0 = anything else, fields included.
export function controlKind(e: UIElement): number {
  if (e.tagName === "label") return 3;
  if (e.tagName !== "input") return 0;
  const type = attributeText(e, "type");
  return type === "checkbox" ? 1 : type === "radio" ? 2 : 0;
}
// A checkbox or radio is told of itself, not of a point.
export function checkedHandler(e: UIElement, name: "onInput" | "onChange"): UICheckedEventHandler | undefined { return e.props[name] as UICheckedEventHandler | undefined; }
export function fieldHandler(e: UIElement, name: "onInput" | "onChange" | "onSubmit"): UIFieldEventHandler | undefined { return e.props[name] as UIFieldEventHandler | undefined; }
// What happened to a field. `target` is the element with the text of that moment, a plain object: a handler may ask for any part of it by a type of its own.
export function fieldEvent(type: "input" | "change" | "submit", value: string, from: UIElement): UIFieldEvent {
  const { nodeKind, tagName, props, children, key, id, className } = from;
  const target: UIFieldTarget = { nodeKind, tagName, props, children, key, id, className, value };
  return { type, value, x: 0, y: 0, target, currentTarget: target };
}

// A drawing written in JSX: `<svg>` is one box, and what is inside it is part of the drawing. The names are those of SVG, or as in React.
export interface UISvgNode { tag: string; names: string[]; values: string[]; children: UISvgNode[] }
const SVG_SHAPES = ["g", "path", "rect", "line", "circle", "ellipse", "polygon", "polyline"];
const SVG_ATTRIBUTES: UITextName[] = [
  "d", "x", "y", "width", "height", "cx", "cy", "r", "rx", "ry", "x1", "y1", "x2", "y2", "points", "fill", "stroke", "strokeWidth", "strokeLinecap",
  "strokeLinejoin", "strokeMiterlimit", "fillRule", "opacity", "fillOpacity", "strokeOpacity", "transform", "viewBox", "preserveAspectRatio", "strokeDasharray",
  "strokeDashoffset", "pathLength",
];
const SVG_NAMES: UITextName[] = [
  "d", "x", "y", "width", "height", "cx", "cy", "r", "rx", "ry", "x1", "y1", "x2", "y2", "points", "fill", "stroke", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "stroke-miterlimit", "fill-rule", "opacity", "fill-opacity", "stroke-opacity", "transform", "viewBox", "preserveAspectRatio",
  "stroke-dasharray", "stroke-dashoffset", "pathLength",
];
// What is inside a drawing is no box of the page.
export function isDrawing(tag: string): boolean { return tag === "svg" || SVG_SHAPES.indexOf(tag) >= 0; }
export function svgNodeOf(e: UIElement): UISvgNode {
  const node: UISvgNode = { tag: e.tagName, names: [], values: [], children: [] };
  for (let i = 0; i < SVG_ATTRIBUTES.length; i++) {
    const name = SVG_ATTRIBUTES[i]!, drawn = SVG_NAMES[i]!, own = attributeText(e, name), text = own.length > 0 || name === drawn ? own : attributeText(e, drawn);
    if (text.length > 0) { node.names.push(drawn); node.values.push(text); }
  }
  addShapes(node.children, childrenOf(e.props.children));
  return node;
}
function addShapes(out: UISvgNode[], nodes: UINode[]): void {
  for (const node of nodes) {
    if (isElement(node)) { if (isDrawing(node.tagName)) out.push(svgNodeOf(node)); }
    else if (isFragment(node)) addShapes(out, node.children);
    else if (isComponentNode(node)) addShapes(out, [runComponent(node, newOwnerScope()).value]);
    else if (isSignal(node)) addShapes(out, [nodeFromSignal(node)]);
  }
}
// The whole drawing as text: the same for two that are the same.
export function svgText(node: UISvgNode): string {
  let out = "<" + node.tag;
  for (let i = 0; i < node.names.length; i++) out += " " + (node.names[i] ?? "") + "=" + (node.values[i] ?? "");
  out += ">";
  for (const child of node.children) out += svgText(child);
  return out + "</>";
}
