// The windows of an app where the system has only one: each is a modal that takes the whole screen, the last one opened over the others.
import { jsx } from "./jsx.ts";
import { oneNode, type UINode } from "./nodes.ts";
import { signal, type Signal } from "./signals.ts";
import { pageOfWindow, registerWindowHost, type OpenedWindow } from "./windows.ts";

interface WindowInPage { id: number; one: OpenedWindow }
const windowsShown: Signal<WindowInPage[]> = signal([]);
let windowsMade = 0;

export function openWindowsInPage(): void {
  registerWindowHost({
    open: (one): void => { windowsMade += 1; windowsShown.set([...windowsShown.get(), { id: windowsMade, one }]); },
    close: (one): void => { windowsShown.set(windowsShown.get().filter((shown) => shown.one !== one)); one.ended(); },
    focus: (one): void => {
      const all = windowsShown.get(), found = all.find((shown) => shown.one === one);
      if (found !== undefined && all[all.length - 1] !== found) windowsShown.set([...all.filter((shown) => shown !== found), found]);
    },
  });
}
const WHOLE = { width: "100%", height: "100%", maxWidth: "100%", maxHeight: "100%", margin: 0, padding: 0, borderWidth: 0 };
function WindowsShown(): UINode {
  return oneNode(windowsShown.get().map(({ id, one }) => jsx("dialog", { open: true, modal: true, style: WHOLE, onClose: (): void => one.close(), children: pageOfWindow(one) }, String(id))));
}
// The page of the app with its windows over it.
export function PageAndWindows(props: { page: UINode }): UINode { return oneNode([props.page, jsx(WindowsShown, {})]); }
