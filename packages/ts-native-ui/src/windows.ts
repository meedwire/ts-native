// More windows of the app, besides the one it starts with. They are of the same program: a signal that changes in one shows in all. Who opens
// them is the system of a computer (`ts-native-ui-gpu/quad-windows`), and on a phone each is a modal over the page (`windows-in-page.ts`).
import { jsx } from "./jsx.ts";
import type { UINode } from "./nodes.ts";

export interface WindowOptions {
  title?: string;
  // px of the page. No larger than the screen.
  width?: number;
  height?: number;
  // It is gone, whether the person or the app closed it.
  onClose?: () => void;
}
export interface AppWindow {
  readonly isOpen: boolean;
  close(): void;
  // Brings it to the front.
  focus(): void;
}

// What opens and closes the windows of the system. It does so after what is running, never inside the call.
export interface WindowHost {
  open(one: OpenedWindow): void;
  close(one: OpenedWindow): void;
  focus(one: OpenedWindow): void;
}
let windowHost: WindowHost | undefined = undefined;
export function registerWindowHost(own: WindowHost): void { windowHost = own; }

export class OpenedWindow implements AppWindow {
  isOpen = true;
  // Told when what runs is of this window (true), and when it is no longer.
  around: ((inside: boolean) => void) | undefined = undefined;
  constructor(readonly content: (window: AppWindow) => UINode, readonly options: WindowOptions) {}
  close(): void { if (this.isOpen) windowHost?.close(this); }
  focus(): void { if (this.isOpen) windowHost?.focus(this); }
  // Of the host: the window is gone.
  ended(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.options.onClose?.();
  }
}
// A component, so that what it reads runs it again.
function WindowPage(props: { window: OpenedWindow }): UINode { return props.window.content(props.window); }
export function pageOfWindow(one: OpenedWindow): UINode { return jsx(WindowPage, { window: one }); }

export function startWindow(one: OpenedWindow): OpenedWindow {
  if (windowHost === undefined) throw new Error("[ts-native-ui] openWindow: the app has no window yet, or its own files do not name openWindow");
  windowHost.open(one);
  return one;
}
// Opens a window that shows what CONTENT returns.
export function openWindow(content: (window: AppWindow) => UINode, options: WindowOptions = {}): AppWindow { return startWindow(new OpenedWindow(content, options)); }
