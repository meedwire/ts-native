import { Link, signal, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { FlatList, Pressable, Text, View, type ListRenderItemInfo } from "@meedwire/ts-native-ui-react-native";

import { projectRow } from "../components/project-row";

function scenario(path: string): string {
  if (path === "/scroll-lab-volume") return "volume";
  if (path === "/scroll-lab-deep") return "deep";
  if (path === "/scroll-lab-mixed") return "mixed";
  if (path === "/scroll-lab-rich") return "rich";
  return "base";
}

function itemKey(item: number): string {
  return "lab-row-" + item;
}

// Of the module, so that the page opened again says the same.
const selected = signal("Tap a row");

export default function ScrollLabPage(): UINode {
  const mode = scenario(usePathname());
  const count = mode === "volume" ? 1000 : 100;
  const data: number[] = [];
  for (let i = 0; i < count; i++) data.push(i);

  function renderRow(info: ListRenderItemInfo<number>): UINode {
    const i = info.item;
    if (mode === "rich") return projectRow(i, () => selected.set("Selected " + (i + 1)));
    const even = i % 2 === 0;
    const size = mode === "mixed" ? (even ? "lab-short" : "lab-tall") : "lab-fixed";
    const label = <Text className="lab-label">{"Row " + (i + 1)}</Text>;
    return (
      <Pressable nativeID={itemKey(i)} className={(even ? "lab-row " : "lab-row lab-alt ") + size}
        onPress={() => selected.set("Selected " + (i + 1))}>
        {mode === "deep" ? <View><View><View><View>{label}</View></View></View></View> : label}
      </Pressable>
    );
  }

  function tab(name: string): string {
    return mode === name ? "lab-tab lab-current" : "lab-tab";
  }

  return (
    <section id="scene-scroll-lab" className="scene-panel">
      <div className="lab-head">
        <h2 className="scene-title">Scroll Lab</h2>
        <span id="lab-selected" className="lab-selected" value={selected} />
      </div>
      <div className="lab-tabs">
        <Link className={tab("base")} href="/scroll-lab">100</Link>
        <Link className={tab("volume")} href="/scroll-lab-volume">1,000</Link>
        <Link className={tab("deep")} href="/scroll-lab-deep">Deep</Link>
        <Link className={tab("mixed")} href="/scroll-lab-mixed">Mixed</Link>
        <Link className={tab("rich")} href="/scroll-lab-rich">Rich</Link>
      </div>
      <FlatList nativeID={"lab-list-" + mode} className="lab-list" data={data}
        keyExtractor={itemKey} estimatedItemSize={mode === "rich" ? 96 : 48} renderItem={renderRow} />
    </section>
  );
}
