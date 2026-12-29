// The page of `fixtures/checks/ts-native-ui/query_hooks/page.tsx` over the real react-dom, for `original.test.ts`.
import { JSDOM } from "jsdom";
import { act, createElement, type ReactNode } from "react";

const { window } = new JSDOM("<!doctype html><body></body>");
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");

export interface Page { click(id: string): Promise<void>; change(what: () => void): Promise<void>; texts(): string; close(): Promise<void> }
export function print(line: string): void { console.log(line); }
export async function settle(): Promise<void> { for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => { setTimeout(resolve, 0); }); }
function Shown(props: { app: () => ReactNode }): ReactNode { return createElement("div", null, props.app()); }
export async function openPage(app: () => ReactNode): Promise<Page> {
  const holder = window.document.createElement("div"), root = createRoot(holder);
  const change = (what: () => void): Promise<void> => act(async () => { what(); await settle(); });
  window.document.body.append(holder);
  await change(() => root.render(createElement(Shown, { app })));
  return {
    click: (id) => change(() => { holder.querySelector(`#${id}`)?.dispatchEvent(new window.MouseEvent("click", { bubbles: true })); }),
    change,
    texts: () => [...holder.querySelectorAll("p, button")].map((block) => block.textContent).join(" "),
    async close(): Promise<void> { await change(() => root.unmount()); holder.remove(); },
  };
}
