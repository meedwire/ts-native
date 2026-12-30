import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { Drawer, Stack, Tabs, back, openDrawer, push, signal, useParams, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { RoutedPage, setRoutes } from "../../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";

// `Tabs` and `Drawer`, compiled: each screen stays as it was left, and the header is of the one that shows.
const ESCAPE = 9;
const signedIn = signal(true);
const Layout = (): UINode => (
  <Tabs screenOptions={{ headerShown: false }} tabBarStyle={{ height: 40, backgroundColor: "#333333" }}>
    <Tabs.Screen name="index" options={{ title: "A", tabBarIcon: ({ focused }) => <div className="icon" id={focused ? "on" : "off"} /> }} />
    <Tabs.Screen name="orders" options={{ title: "B", tabBarBadge: 2 }} />
    <Tabs.Protected guard={signedIn.get()}><Tabs.Screen name="menu" options={{ title: "C" }} /></Tabs.Protected>
  </Tabs>
);
const Folder = (): UINode => <Stack screenOptions={{ headerShown: false }} />;
const Menu = (): UINode => (
  <Drawer drawerStyle={{ width: 80, backgroundColor: "#ffff00" }}>
    <Drawer.Screen name="index" options={{ title: "One", headerRight: () => <div id="right" /> }} />
    <Drawer.Screen name="two" options={{ title: "Two" }} />
  </Drawer>
);
const count = signal(0);
const Counted = (): UINode => <p className="said" id={`count${count.get()}`} />;
const Home = (): UINode => <div id="home" onClick={() => count.set(count.get() + 1)}><Counted /></div>;
const Orders = (): UINode => <div id="orders" onClick={() => push("/orders/7")} />;
const Order = (): UINode => <div id="order"><p className="said" id={`order${useParams().id ?? ""}`} /><p className="said" id={`at${usePathname().length}`} /></div>;
const One = (): UINode => <div id="one" />;
const Two = (): UINode => <div id="two" />;

setRoutes([
  { path: "/", layouts: [Layout], names: ["index"], page: Home },
  { path: "/orders", layouts: [Layout, Folder], names: ["orders", "index"], page: Orders },
  { path: "/orders/[id]", layouts: [Layout, Folder], names: ["orders", "[id]"], page: Order },
  { path: "/menu", layouts: [Layout, Menu], names: ["menu", "index"], page: One },
  { path: "/menu/two", layouts: [Layout, Menu], names: ["menu", "two"], page: Two },
], "");

describeScene("Tabs and Drawer", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #home { height: 300px; background: #0000ff; }
    #orders { height: 160px; background: #ff0000; }
    #order { height: 160px; background: #00ff00; }
    #one { height: 60px; background: #ff00ff; }
    #two { height: 60px; background: #00ffff; }
    #right { width: 20px; height: 20px; background: #ff8800; }
    .icon { width: 10px; height: 10px; }
    .said { height: 0; margin: 0; }
    /* Counts the elements of each parent before they are written: nothing else changes. */
    .none:last-child { color: #ff0000; }
    .ntui-drawer-item { height: 30px; }
  `);
  scene.root(() => <RoutedPage />);
  scene.expectPixel(5, 5).toBeColor("#0000ff");
  scene.expectPixel(5, 165).toBeColor("#333333");
  scene.expectLayout("#on").toMatchBox({ x: 35, y: 160, width: 10, height: 10 });
  scene.action("something changes in the first tab", action => action.click({ x: 50, y: 50 }));
  scene.expectLayout("#count1").toMatchBox({ x: 0, y: 0, width: 240, height: 0 });
  scene.action("the bar goes to another tab", action => action.click({ x: 120, y: 190 }));
  scene.expectPixel(5, 5).toBeColor("#ff0000");
  scene.expectLayout("#off").toMatchBox({ x: 35, y: 160, width: 10, height: 10 });
  scene.action("a page over the one of the tab", action => action.click({ x: 50, y: 50 }));
  scene.expectLayout("#order7").toMatchBox({ x: 0, y: 0, width: 240, height: 0 });
  scene.action("the first tab is as it was left", action => action.click({ x: 40, y: 190 }));
  scene.expectPixel(5, 5).toBeColor("#0000ff");
  scene.expectLayout("#count1").toMatchBox({ x: 0, y: 0, width: 240, height: 0 });
  scene.action("and so is the other", action => action.click({ x: 120, y: 190 }));
  scene.expectLayout("#at9").toMatchBox({ x: 0, y: 0, width: 240, height: 0 });
  scene.action("back in the tab, and then to the first one", () => { back(); });
  scene.expectPixel(5, 5).toBeColor("#ff0000");
  scene.action("back once more", () => { back(); });
  scene.expectPixel(5, 5).toBeColor("#0000ff");
  scene.action("a tab with a drawer", action => action.click({ x: 200, y: 190 }));
  scene.expectPixel(5, 60).toBeColor("#ff00ff");
  scene.expectLayout("#right").toMatchBox({ x: 212, y: 14, width: 20, height: 20 });
  scene.action("its list opens over the page", () => openDrawer());
  scene.expectPixel(5, 100).toBeColor("#ffff00");
  scene.action("Escape closes it", action => action.key(ESCAPE));
  scene.expectPixel(5, 60).toBeColor("#ff00ff");
  scene.action("one of the list", () => openDrawer());
  scene.action("goes to its screen", action => action.click({ x: 20, y: 45 }));
  scene.expectPixel(5, 60).toBeColor("#00ffff");
  scene.action("a guard closes the tab that shows", () => signedIn.set(false));
  scene.expectPixel(5, 5).toBeColor("#0000ff");
});

console.log("TS_NATIVE_UI_ROUTE_TABS_DONE");
