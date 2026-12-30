import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { Stack, back, dismissAll, push, replace, useParams, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { PageAndModals, openRoutesInModals } from "@meedwire/ts-native-ui/route-modals";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { RoutedPage, setRoutes } from "../../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";

// `presentation: "modal"`, compiled: the screen over the page, with its header, the layout of its folder and a history of its own.
const ESCAPE = 9;
const Layout = (): UINode => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="index" />
    <Stack.Screen name="orders" options={{ presentation: "modal", title: "Order", headerShown: true, animation: "none" }} />
    <Stack.Screen name="sheet" options={{ presentation: "transparentModal", animation: "none" }} />
  </Stack>
);
const Folder = (props: { children: UINode }): UINode => <div id="folder">{props.children}</div>;
const Home = (): UINode => <div id="home" onClick={() => push("/orders/7")}><p className="said" id={`home${usePathname().length}`} /></div>;
const Order = (): UINode => <div id="order" onClick={() => push("/orders/8")}><p className="said" id={`order${useParams().id ?? ""}`} /></div>;
const Sheet = (): UINode => <div id="sheet" onClick={() => replace("/orders/9")} />;

openRoutesInModals();
setRoutes([
  { path: "/", layouts: [Layout], names: ["index"], page: Home },
  { path: "/orders/[id]", layouts: [Layout, Folder], names: ["orders", "[id]"], page: Order },
  { path: "/sheet", layouts: [Layout], names: ["sheet"], page: Sheet },
], "");

describeScene("Screens in modals", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #home { width: 200px; height: 160px; background: #0000ff; }
    #folder { padding: 10px; background: #ff0000; }
    #order { height: 60px; background: #00ff00; }
    #sheet { height: 40px; background: #ffff00; }
    .said { height: 0; margin: 0; }
    .ntui-stack-modal::backdrop { display: none; }
  `);
  scene.root(() => <PageAndModals page={<RoutedPage />} />);
  scene.action("it opens over the page, that keeps its address", action => {
    action.click({ x: 10, y: 10 });
    action.expectPixelToBeColor(2, 50, "#ff0000");
    action.expectPixelToBeColor(100, 100, "#00ff00");
    action.expectHitTestToBe({ x: 100, y: 100 }, "#order");
  });
  scene.expectLayout("#order7").toMatchBox({ x: 10, y: 58, width: 180, height: 0 });
  scene.expectLayout("#home1").toMatchBox({ x: 0, y: 0, width: 200, height: 0 });
  scene.action("another over it", action => action.click({ x: 100, y: 100 }));
  scene.expectLayout("#order8").toMatchBox({ x: 10, y: 58, width: 180, height: 0 });
  scene.action("Escape closes the one on top", action => action.key(ESCAPE));
  scene.expectLayout("#order7").toMatchBox({ x: 10, y: 58, width: 180, height: 0 });
  scene.action("and then the other", action => action.key(ESCAPE));
  scene.expectPixel(100, 100).toBeColor("#0000ff");
  scene.action("the page is seen behind a transparent one", () => push("/sheet"));
  scene.expectPixel(100, 20).toBeColor("#ffff00");
  scene.expectPixel(100, 100).toBeColor("#0000ff");
  scene.action("another modal in its place", action => action.click({ x: 100, y: 20 }));
  scene.expectLayout("#order9").toMatchBox({ x: 10, y: 58, width: 180, height: 0 });
  scene.action("back closes it", () => back());
  scene.expectPixel(100, 100).toBeColor("#0000ff");
  scene.action("and dismissAll closes all", () => { push("/orders/7"); push("/orders/8"); dismissAll(); });
  scene.expectPixel(100, 100).toBeColor("#0000ff");
});

console.log("TS_NATIVE_UI_ROUTE_MODALS_DONE");
