// What the scripts of `order.tsx` do with a page. The same names, over react-dom, are in `packages/ts-native-ui-react/original/page.ts`.
import { console } from "native:console";
import type { ReactNode } from "react";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import type { UINode } from "@meedwire/ts-native-ui";

export interface Page { click(id: string): void; change(what: () => void): void; texts(): string; close(): void }
export function print(line: string): void { console.log(line); }
function Shown(props: { app: () => ReactNode }) { return <div>{props.app()}</div>; }
export function openPage(app: () => ReactNode): Page {
  const node: UINode = <Shown app={app} />;
  const page = new ScenePage(node, parse("p, button { display: block; width: 300px; height: 20px; margin: 0; padding: 0; border: 0; font-size: 10px; }"), 400, 4000, 1, {});
  return {
    click(id: string): void {
      const place = page.places(`#${id}`)[0];
      if (place === undefined) throw new Error(`no #${id}`);
      const box = page.boxOf(place);
      page.tap(box.x + box.width / 2, box.y + box.height / 2);
    },
    change(what: () => void): void { what(); page.frames(); },
    // What is side by side is of one block.
    texts(): string {
      let out = "", y = -1;
      for (const line of page.lines()) { out += (y === line.y || y < 0 ? "" : " ") + line.text; y = line.y; }
      return out;
    },
    close(): void { page.close(); },
  };
}
