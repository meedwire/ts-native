// What the script of `order.tsx` does with a page. The same names, over react-dom, are in `packages/ts-native-ui-query/original/page.ts`.
import { console } from "native:console";
import { setTimeout } from "native:timers";
import type { ReactNode } from "react";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import type { UINode } from "@meedwire/ts-native-ui";

export interface Page { click(id: string): Promise<void>; change(what: () => void): Promise<void>; texts(): string; close(): Promise<void> }
export function print(line: string): void { console.log(line); }
/** What waits for an answer goes on. */
export async function settle(): Promise<void> { for (let turn = 0; turn < 3; turn++) await new Promise<void>((resolve) => { setTimeout(resolve, 0); }); }
function Shown(props: { app: () => ReactNode }) { return <div>{props.app()}</div>; }
export async function openPage(app: () => ReactNode): Promise<Page> {
  const node: UINode = <Shown app={app} />;
  const page = new ScenePage(node, parse("p, button { display: block; width: 300px; height: 20px; margin: 0; padding: 0; border: 0; font-size: 10px; }"), 400, 4000, 1, {});
  const change = async (what: () => void): Promise<void> => {
    what();
    page.frames();
    await settle();
    page.frames();
  };
  await change(() => {});
  return {
    click: (id) => change(() => {
      const place = page.places(`#${id}`)[0];
      if (place === undefined) throw new Error(`no #${id}`);
      const box = page.boxOf(place);
      page.tap(box.x + box.width / 2, box.y + box.height / 2);
    }),
    change,
    // What is side by side is of one block.
    texts(): string {
      let out = "", y = -1;
      for (const line of page.lines()) { out += (y === line.y || y < 0 ? "" : " ") + line.text; y = line.y; }
      return out;
    },
    async close(): Promise<void> { await change(() => page.close()); },
  };
}
