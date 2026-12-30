import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { Stack, Tabs, back, push, replace, signal, useParams, type UINode } from "@meedwire/ts-native-ui";
import { openRoutesInCards } from "@meedwire/ts-native-ui/route-cards";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { RoutedPage, setRoutes } from "../../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";

// `animation` in a Stack, compiled: the page that comes and the one that leaves are both there while it moves, each with its header.
const Layout = (): UINode => (
  <Stack screenOptions={{ animation: "slide_from_right" }}>
    <Stack.Screen name="index" options={{ headerShown: false }} />
    <Stack.Screen name="order/[id]" options={{ title: "Order", headerShown: true, headerRight: () => <div className="right" /> }} />
    <Stack.Screen name="flat" options={{ animation: "none", headerShown: false }} />
  </Stack>
);
const Bar = (): UINode => <Tabs screenOptions={{ headerShown: false }} tabBarStyle={{ height: 40, backgroundColor: "#333333" }} />;
const count = signal(0);
const Home = (): UINode => <div id="home" onClick={() => count.set(count.get() + 1)}><p className="said" id={`count${count.get()}`} /></div>;
const Order = (): UINode => <div className="order"><p className="said" id={`order${useParams().id ?? ""}`} /></div>;
const Flat = (): UINode => <div id="flat" />;

openRoutesInCards();
setRoutes([
  { path: "/", layouts: [Layout], names: ["index"], page: Home },
  { path: "/order/[id]", layouts: [Layout], names: ["order/[id]"], page: Order },
  { path: "/flat", layouts: [Layout], names: ["flat"], page: Flat },
  { path: "/tab", layouts: [Layout, Bar], names: ["(tabs)", "tab"], page: Home },
], "");

describeScene("A Stack that moves", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    @keyframes ntui-in { from { transform: translateX(100%) } to { transform: translateX(0) } }
    @keyframes ntui-out { from { transform: translateX(0) } to { transform: translateX(100%) } }
    @keyframes ntui-stays { from { opacity: 1 } to { opacity: 1 } }
    .ntui-card { background: #ffffff; }
    .ntui-card { z-index: 1 }
  .ntui-card-out { z-index: 0 }
  .ntui-forth > .ntui-card-slide_from_right { animation: ntui-in 400ms linear; }
    .ntui-back > .ntui-card-out.ntui-card-slide_from_right { animation: ntui-out 400ms linear both; z-index: 2; }
    .ntui-forth > .ntui-card-out.ntui-card { animation: ntui-stays 400ms; }
    .ntui-holds > .ntui-card:first-child { animation: none; z-index: 0; }
    #home { height: 300px; background: #0000ff; }
    .order { height: 300px; background: #00ff00; }
    #flat { height: 300px; background: #ff0000; }
    .right { width: 20px; height: 20px; background: #ff8800; }
    .said { height: 0; margin: 0; }
  `);
  scene.root(() => <RoutedPage />);
  scene.expectPixel(5, 5).toBeColor("#0000ff");
  scene.action("a page comes", action => { action.click({ x: 50, y: 50 }); push("/order/7"); action.advanceTime(16); action.advanceTime(200); });
  scene.expectPixel(20, 100).toBeColor("#0000ff");
  scene.expectPixel(180, 100).toBeColor("#00ff00");
  scene.action("until it is there", action => { action.advanceTime(300); });
  scene.expectPixel(20, 100).toBeColor("#00ff00");
  scene.expectPixel(180, 24).toBeColor("#ff8800");
  scene.expectLayout("#order7").toMatchBox({ x: 0, y: 48, width: 200, height: 0 });
  scene.action("back: it goes over the one before", action => { back(); action.advanceTime(16); action.advanceTime(200); });
  scene.expectPixel(20, 100).toBeColor("#0000ff");
  scene.expectPixel(180, 100).toBeColor("#00ff00");
  scene.action("until it is gone", action => { action.advanceTime(300); });
  scene.expectPixel(180, 100).toBeColor("#0000ff");
  scene.expectLayout("#count1").toMatchBox({ x: 0, y: 0, width: 200, height: 0 });
  scene.action("one with no animation is there at once", action => { push("/flat"); action.advanceTime(16); });
  scene.expectPixel(20, 100).toBeColor("#ff0000");
  scene.action("and so is a replace", action => { replace("/order/8"); action.advanceTime(16); });
  scene.expectPixel(20, 100).toBeColor("#00ff00");
  scene.action("in the middle of a movement, what comes with none covers all", action => { push("/order/9"); action.advanceTime(48); push("/flat"); action.advanceTime(16); });
  scene.expectPixel(20, 100).toBeColor("#ff0000");
  scene.expectPixel(180, 100).toBeColor("#ff0000");
  scene.action("tabs, and a page over them", action => { push("/tab"); action.advanceTime(500); push("/order/1"); action.advanceTime(16); action.advanceTime(200); });
  scene.expectPixel(20, 100).toBeColor("#0000ff");
  scene.expectPixel(20, 190).toBeColor("#333333");
  scene.expectPixel(180, 190).toBeColor("#00ff00");
  scene.action("they are there on the way back", action => { action.advanceTime(500); back(); action.advanceTime(16); action.advanceTime(200); });
  scene.expectPixel(20, 190).toBeColor("#333333");
  scene.expectPixel(180, 190).toBeColor("#00ff00");
  scene.action("and stay", action => { action.advanceTime(300); });
  scene.expectPixel(180, 190).toBeColor("#333333");
});

console.log("TS_NATIVE_UI_ROUTE_CARDS_DONE");
