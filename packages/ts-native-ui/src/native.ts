// A component of the system (a map, a page of the web, a video) as an element of the page. The app says how it is made and what its props
// do to it; its place, its size, its corners and what is over it come from the page, like those of any other element.
import type { ptr } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import type { InlineStyle } from "./inline-style.ts";
import { jsx } from "./jsx.ts";
import { askForFrame } from "./signals.ts";
import type { UINode, UITextValue } from "./nodes.ts";

export interface NativeViewBox { id?: UITextValue; className?: UITextValue; style?: InlineStyle }
/** A view of the system: the object that `apple:` or `android:` gives, or its address, as a `HWND`. */
export type SystemView = number | { get nativeReference(): ptr; nativeRelease: () => void };
/** `now` is what the functions of its events read. */
interface Shown<V, P> { view: V; now: { props: P } }
export interface NativeViewAbout<V extends SystemView, P> {
  /** Makes the view, when the element is first in view. An event of it comes later, when the element may have other props: `now` answers them. */
  create: (props: P, now: () => P) => V;
  /** Takes the props to the view: once after `create`, and each time the element has new ones. */
  update?: (view: V, props: P) => void;
  /** The element is gone, and the view is out of the window already. After this an object of the system is given back: nobody may use it. */
  destroy?: (view: V) => void;
}

let used = false;
/** Only the window of an app that has one of these leaves room for them under the page. */
export function usesNativeViews(): boolean { return used; }

export function nativeView<V extends SystemView, P extends object>(about: NativeViewAbout<V, P>): (props: P & NativeViewBox) => UINode {
  used = true;
  // The page knows a view by its address. What is here is what holds the object of the system while its element exists.
  const shown = new Map<number, Shown<V, P>>();
  return (props: P & NativeViewBox) => jsx("native", {
    id: props.id, className: props.className, style: props.style,
    mount: {
      about, props,
      create: (): number => {
        const now = { props }, latest = (): P => { askForFrame(); return now.props; }, view = about.create(props, latest), address = typeof view === "number" ? view : mem.addr(view.nativeReference);
        shown.set(address, { view, now });
        return address;
      },
      update: (address: number): void => {
        const one = shown.get(address);
        if (one === undefined) return;
        one.now.props = props;
        about.update?.(one.view, props);
      },
      destroy: (address: number): void => {
        const one = shown.get(address);
        shown.delete(address);
        if (one === undefined) return;
        about.destroy?.(one.view);
        // The view has the functions of its events, and they have the view: who lets go first is the program.
        if (typeof one.view !== "number") one.view.nativeRelease();
      },
    },
  });
}
