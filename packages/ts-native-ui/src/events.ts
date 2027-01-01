// What the handlers of an app receive.
import type { UIElement } from "./nodes.ts";

// A click, a press, or something that happened to a field: those come from no point, so `x` and `y` are 0.
export interface UIPointerEvent {
  value?: string;
  type: "click" | "press" | "input" | "change" | "focus" | "blur" | "submit";
  x: number;
  y: number;
  target: UIElement;
  currentTarget: UIElement;
}
// The field an event came from, with the text it had at that moment.
export interface UIFieldTarget extends UIElement { readonly value: string }
// Something written or chosen in a field: `event.target.value`, as on the web, and `event.value` say the same.
export interface UIFieldEvent extends UIPointerEvent {
  value: string;
  target: UIFieldTarget;
  currentTarget: UIFieldTarget;
}
// Pointer Events of W3C: a finger or the mouse, as it goes. It bubbles, and `currentTarget` says where it is on the way.
export interface UIPointerInputEvent {
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel";
  // In px of the window; 0 in a `pointercancel`, as in Chrome.
  clientX: number;
  clientY: number;
  // 1 = the mouse; each finger has the next one.
  pointerId: number;
  pointerType: "mouse" | "touch";
  button: number;
  buttons: number;
  isPrimary: boolean;
  target: UIElement;
  currentTarget: UIElement;
  defaultPrevented: boolean;
  cancelBubble: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  // Those of `Element`: they act for `currentTarget`, as `event.currentTarget.setPointerCapture(id)` does on the web.
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
}
export type UIPointerInputHandler = (event: UIPointerInputEvent) => unknown;
// CSS Animations 1. `animationName` is the name of the `@keyframes`; `elapsedTime` in seconds, as W3C counts it. It is told after
// the frame that shows the value.
export interface UIAnimationEvent {
  type: "animationstart" | "animationiteration" | "animationend" | "animationcancel";
  animationName: string;
  elapsedTime: number;
  pseudoElement: string;
  target: UIElement;
  currentTarget: UIElement;
}
// CSS Transitions 1. `propertyName` is the property on its way; `elapsedTime` in seconds.
export interface UITransitionEvent {
  type: "transitionrun" | "transitionstart" | "transitionend" | "transitioncancel";
  propertyName: string;
  elapsedTime: number;
  pseudoElement: string;
  target: UIElement;
  currentTarget: UIElement;
}
export interface UIScrollEvent {
  type: "scroll";
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
  scrollX: number;
  scrollY: number;
  maxScrollX: number;
  maxScrollY: number;
  target: UIElement;
  currentTarget: UIElement;
}
// Where a box is in its parent and its size, in px: when it appears and each time one of them changes, before the frame that shows it.
export interface UILayoutEvent {
  type: "layout";
  x: number;
  y: number;
  width: number;
  height: number;
  target: UIElement;
  currentTarget: UIElement;
}
// Of an <img>: `load` when the picture is there, `error` when it was refused or could not be decoded.
export interface UIImageEvent {
  type: "load" | "error";
  // The source that was chosen among those of `<picture>` and `srcset`.
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  // Why it failed; "" for `load`.
  reason: string;
}
// A checkbox or radio at the moment of the event: `checked` is the value it asks for, also when the app decides it.
export interface UICheckedTarget {
  type: "checkbox" | "radio";
  checked: boolean;
  id: string;
  name: string;
  // "on" when the app gave none, as in HTML.
  value: string;
  disabled: boolean;
}
export interface UICheckedEvent {
  type: "input" | "change";
  target: UICheckedTarget;
  currentTarget: UICheckedTarget;
}
export type UIEventHandler = (event: UIPointerEvent) => unknown;
export type UIFieldEventHandler = (event: UIFieldEvent) => unknown;
// A person opened or closed a `<details>`, or a modal `<dialog>` opened or closed.
export interface UIToggleEvent { type: "toggle"; open: boolean; target: UIElement; currentTarget: UIElement }
/** Who uses the app asked a modal `<dialog>` to close: Escape, the back of the system, or a click beside it. */
export interface UICloseEvent { type: "close"; target: UIElement; currentTarget: UIElement }
export type UICloseHandler = (event: UICloseEvent) => unknown;
export type UIToggleHandler = (event: UIToggleEvent) => unknown;
export type UIScrollEventHandler = (event: UIScrollEvent) => unknown;
export type UILayoutEventHandler = (event: UILayoutEvent) => unknown;
export type UIAnimationEventHandler = (event: UIAnimationEvent) => unknown;
export type UITransitionEventHandler = (event: UITransitionEvent) => unknown;
export type UIImageEventHandler = (event: UIImageEvent) => unknown;
export type UICheckedEventHandler = (event: UICheckedEvent) => unknown;
