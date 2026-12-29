// What a frame of a list costs while it is scrolled by the page around it, with rows made of components and a sheet with rules about places.
// No window and no GPU: the tree, the layout and the painting. Runs from the shell of a phone too.
//   LIST <rows come or not> frames <n> us <middle> <95th of 100> <most> bytes <made per frame>
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { performance } from "native:performance";
import "native:string";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { FlatList, Pressable, ScrollView, Text, View } from "@meedwire/ts-native-ui-react-native";
import { parse } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "../src/box-tree/memory.ts";
import { QUAD } from "../src/box-tree/paint.ts";
import { Screen } from "../src/box-tree/screen.ts";

const listLibrary = foreign.lib("c");
const listCollect = listLibrary.fn<() => usize>("ntsc_gc_collect"), listLive = listLibrary.fn<() => usize>("ntsc_gc_live_bytes");
const ROOM = 1 << 14, quads = reserveRegion(ROOM * QUAD), WIDTH = 360, HEIGHT = 760, SCALE = 2;
const CSS = `
.page { width: 360px; height: 760px; overflow-y: auto; background: #f8fafc; }
.ntui-rn-view { display: flex; flex-direction: column; align-items: stretch; flex-shrink: 0; position: relative; min-width: 0; min-height: 0; box-sizing: border-box; }
.card { border: 1px solid #e2e8f0; border-top-width: 0; border-bottom-width: 0; background: #ffffff; overflow: hidden; }
.card-first { border-top-width: 1px; } .card:last-child { border-bottom-width: 1px; } .card:first-child .name { color: #0f172a; }
.row { min-height: 60px; padding: 10px 12px; flex-direction: row; align-items: center; gap: 12px; border-top: 1px solid #e2e8f0; }
.photo { width: 44px; height: 44px; border-radius: 8px; background: #f1f5f9; } .dot { position: absolute; right: -2px; bottom: -2px; width: 12px; height: 12px; border-radius: 999px; background: #22c55e; }
.main { flex: 1 1 0px; min-width: 0; gap: 3px; } .name { font-size: 15px; font-weight: 600; color: #0f172a; } .more { font-size: 13px; color: #64748b; } .value { font-size: 16px; font-weight: 700; }
.desk { display: none; }
`;
interface Product { id: string; name: string; more: string; value: string }
const products: Product[] = Array.from({ length: 90 }, (_, i) => ({ id: "p" + i, name: "Produto número " + i, more: "Margem 65% · sobra R$ 2," + i, value: "R$ " + (i + 4) + ",00" }));
const chosen = signal("");
function Photo(props: { tone: string }): UINode { return <View className="photo"><View className="desk"><Text>{props.tone}</Text></View><View className={"dot " + props.tone} /></View>; }
function Row(props: { item: Product; first: boolean; last: boolean; on: boolean; onSelect: (id: string) => void }): UINode {
  const { item, onSelect } = props;
  return (
    <View className={"card" + (props.first ? " card-first" : "")}>
      <Pressable nativeID={"row-" + item.id} className={props.on ? "row on" : "row"} onPress={() => onSelect(item.id)}>
        <Photo tone="success" />
        <View className="main"><Text className="name">{item.name}</Text><Text className="more">{item.more}</Text><View className="desk"><Text className="more">{item.more}</Text></View></View>
        <Text className="value">{item.value}</Text>
        <View className="desk"><Text className="more">{item.id}</Text></View>
      </Pressable>
    </View>
  );
}
function App(): UINode {
  return (
    <ScrollView className="page">
      <FlatList nativeID="products" scrollEnabled={false} data={products} keyExtractor={(item: Product) => item.id} estimatedItemSize={61}
        renderItem={({ item, index }: { item: Product; index: number }) => <Row item={item} first={index === 0} last={index === 89} on={false} onSelect={(id) => chosen.set(id)} />} />
    </ScrollView>
  );
}
const screen = new Screen(<App />, parse(CSS), WIDTH, HEIGHT, SCALE);
let now = 0;
function one(by: number): number {
  now += 16;
  const start = performance.now();
  screen.wheel(WIDTH / 2, 300, 0, by);
  screen.frame(now);
  screen.paint(quads, ROOM);
  return (performance.now() - start) * 1000;
}
function run(name: string, frames: number, by: (frame: number) => number): void {
  const costs: number[] = [];
  let made = 0;
  listCollect();
  for (let i = 0; i < frames; i++) {
    const before = listLive();
    costs.push(one(by(i)));
    const after = listLive();
    if (after > before) made += after - before;
  }
  costs.sort((a, b) => a - b);
  const at = (part: number): number => Math.round(costs[Math.floor((frames - 1) * part)] ?? 0);
  console.log("LIST " + name + " frames " + frames + " us " + at(0.5) + " " + at(0.95) + " " + at(1) + " bytes " + Math.round(made / frames));
}
one(0);
run("first", 100, () => 40);
for (let i = 0; i < 40; i++) one(-1000);
run("rows", 200, (i) => i % 100 < 50 ? 40 : -40);
run("still", 200, (i) => i % 2 === 0 ? 2 : -2);
