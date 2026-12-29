// The page of `fixtures/checks/ts-native-ui/react_hooks/page.tsx` over the real react-dom, for `original.test.ts`.
import { JSDOM } from "jsdom";
import { act, createElement, type ReactNode } from "react";

const { window } = new JSDOM("<!doctype html><body></body>");
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");

export interface Page { click(id: string): void; change(what: () => void): void; texts(): string; close(): void }
export function print(line: string): void { console.log(line); }
function Shown(props: { app: () => ReactNode }): ReactNode { return createElement("div", null, props.app()); }
export function openPage(app: () => ReactNode): Page {
  const holder = window.document.createElement("div"), root = createRoot(holder);
  window.document.body.append(holder);
  act(() => root.render(createElement(Shown, { app })));
  return {
    click(id: string): void { act(() => { holder.querySelector(`#${id}`)?.dispatchEvent(new window.MouseEvent("click", { bubbles: true })); }); },
    change(what: () => void): void { act(what); },
    texts(): string {
      // One line for each block, as on the page.
      return [...holder.querySelectorAll("p, button")].map((block) => block.textContent).join(" ");
    },
    close(): void { act(() => root.unmount()); holder.remove(); },
  };
}
