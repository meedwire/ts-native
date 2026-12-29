// `../run.ts` over the real react-dom, in a document of jsdom: `hooks/ui.tsx` runs as it is. There is no layout nor drawing here, and there is in the other.
import { JSDOM } from "jsdom";
import type { ReactNode } from "react";

const { window } = new JSDOM("<!doctype html><body></body>");
Object.assign(globalThis, { window, document: window.document });
const { createRoot } = await import("react-dom/client"), { flushSync } = await import("react-dom");

const TIMES = 4000, ALL = 40;
export const COUNT = 1000;
export function measure(page: () => ReactNode, one: (i: number) => void, all: () => void): void {
  const holder = window.document.createElement("div"), root = createRoot(holder);
  window.document.body.append(holder);
  const start = performance.now();
  flushSync(() => root.render(page()));
  // Its effects give the setters; they run now.
  flushSync(() => {});
  const mounted = performance.now();
  for (let i = 0; i < TIMES; i++) flushSync(() => one(i % COUNT));
  const ones = performance.now();
  for (let i = 0; i < ALL; i++) flushSync(all);
  const alls = performance.now();
  if (holder.textContent?.startsWith("0 88") !== true) throw new Error(`the page did not change: ${holder.textContent?.slice(0, 20)}`);
  console.log(`mount ${((mounted - start) * 1000 / COUNT).toFixed(2)} us each; one ${((ones - mounted) * 1000 / TIMES).toFixed(2)} us; all ${((alls - ones) * 1000 / ALL / COUNT).toFixed(2)} us each`);
}
