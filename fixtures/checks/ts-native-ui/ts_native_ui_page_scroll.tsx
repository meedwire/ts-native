import { console } from "native:console";
import { back, push, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { RoutedPage, setRoutes } from "../../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";

// A janela e a caixa do layout ficam quando a página troca: a nova começa no início, e a anterior volta onde estava.
function Layout(props: { children: UINode }): UINode {
  return (
    <div>
      <div id="menu"><div id="items" /></div>
      <div id="box">{props.children}</div>
    </div>
  );
}
function First(): UINode { return <div className="page"><div id="first" onClick={() => push("/second")} /></div>; }
function Second(): UINode { return <div className="page"><div id="second" onClick={() => back()} /></div>; }
setRoutes([{ path: "/", layouts: [Layout], page: First }, { path: "/second", layouts: [Layout], page: Second }], "");

describeScene("PageScroll", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <RoutedPage />);
  scene.css(`
    #menu { height: 40px; overflow-y: auto; }
    #items { height: 400px; background-color: #222222; }
    #box { height: 160px; overflow-y: auto; }
    .page { height: 900px; }
    #first, #second { margin-top: 10px; height: 200px; background-color: #333333; }
  `);
  scene.action("rolar e abrir a segunda", action => {
    action.scroll("#menu", { deltaY: 30 });
    action.scroll("#box", { deltaY: 60 });
    action.expectLayout("#first").toMatchBox({ x: 0, y: -10, width: 300, height: 200 });
    action.click("#first");
    action.expectLayout("#second").toMatchBox({ x: 0, y: 50, width: 300, height: 200 });
    action.expectLayout("#items").toMatchBox({ x: 0, y: -30, width: 300, height: 400 });
  });
  scene.action("voltar", action => {
    action.click("#second");
    action.expectLayout("#first").toMatchBox({ x: 0, y: -10, width: 300, height: 200 });
  });
});

console.log("TS_NATIVE_UI_PAGE_SCROLL_DONE");
