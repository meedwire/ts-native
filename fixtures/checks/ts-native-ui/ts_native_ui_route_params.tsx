import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { Stack, getRouterState, push, replace, signal, useLocalSearchParams, useParams, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { RoutedPage, setRoutes } from "../../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";

// The params of an address go to the page by any name and decoded, and a page asked for in the step that opens its guard is the one that shows.
const user = signal("");
const Root = (): UINode => (
  <Stack screenOptions={{ headerShown: false }}>
    <Stack.Protected guard={user.get() !== ""}>
      <Stack.Screen name="index" />
      <Stack.Screen name="terminal" />
    </Stack.Protected>
    <Stack.Protected guard={user.get() === ""}><Stack.Screen name="sign-in" /></Stack.Protected>
  </Stack>
);
const seen: string[] = [];
const Home = (): UINode => { seen.push("home"); return <div className="page" id="home" />; };
const SignIn = (): UINode => <div className="page" id="sign-in" onClick={() => { user.set("ana"); replace("/terminal/7"); }} />;
const Terminal = (): UINode => {
  const { terminalId, nome } = useLocalSearchParams();
  seen.push(`${terminalId ?? "?"} ${nome ?? "-"}`);
  return <div className="page" id="terminal" />;
};
const Order = (): UINode => {
  seen.push(Object.entries(useParams()).map(([name, value]) => `${name}=${value ?? "?"}`).sort().join(","));
  return <div className="page" id="order" />;
};
function told(): void { console.log(`${seen.splice(0).join(" | ")} @ ${getRouterState().stack.join(" ")}`); }

setRoutes([
  { path: "/", layouts: [Root], names: ["index"], page: Home },
  { path: "/terminal/[terminalId]", layouts: [Root], names: ["terminal"], page: Terminal },
  { path: "/terminal/[terminalId]/orders/[id]", layouts: [Root], names: ["terminal"], page: Order },
  { path: "/sign-in", layouts: [Root], names: ["sign-in"], page: SignIn },
], "");

describeScene("Route params and guards", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(".page { height: 100px; } #sign-in { background: #ff0000; } #terminal { background: #00ff00; } #order { background: #0000ff; }");
  scene.root(() => <RoutedPage />);
  scene.expectPixel(5, 5).toBeColor("#ff0000");
  scene.action("signing in goes to the page it asks for", action => action.click({ x: 50, y: 50 }));
  scene.expectPixel(5, 5).toBeColor("#00ff00");
  scene.action("which was the only one that ran", () => told());
  scene.action("names and values decoded", () => push("/terminal/a%2Fb/orders/Jo%C3%A3o?cor%20viva=azul%26verde&nome=Ana+Maria"));
  scene.expectPixel(5, 5).toBeColor("#0000ff");
  scene.action("all of them", () => told());
  scene.action("one that is not well written", () => push("/terminal/100%?nome=%E0%A4%A"));
  scene.expectPixel(5, 5).toBeColor("#00ff00");
  scene.action("stays as it is", () => told());
  scene.action("signing out and asking for a closed page in the same step", () => { user.set(""); push("/"); });
  scene.expectPixel(5, 5).toBeColor("#ff0000");
  scene.action("does not run it", () => told());
});

console.log("TS_NATIVE_UI_ROUTE_PARAMS_DONE");
