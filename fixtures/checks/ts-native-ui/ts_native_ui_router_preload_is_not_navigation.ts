import { console } from "native:console";
import {
  canGoBack,
  preload,
  push,
  registerNavigationCallback,
  usePathname,
} from "@meedwire/ts-native-ui";

let navigationCallbacks = 0;
const readNavigationCallbacks = (): number => navigationCallbacks;

function onNavigation(): void {
  navigationCallbacks += 1;
}

registerNavigationCallback(onNavigation);

const before = usePathname();
preload("/flex-layout");
preload("/flex-layout");

if (usePathname() !== before) throw new Error("preload changed pathname");
if (canGoBack()) throw new Error("preload changed stack");
if (navigationCallbacks !== 0) throw new Error("preload notified navigation");

push("/flex-layout");
if (usePathname() !== "/flex-layout") throw new Error("push did not navigate");
if (readNavigationCallbacks() !== 1) throw new Error("push did not notify once");

push("/flex-layout");
if (readNavigationCallbacks() !== 1) throw new Error("same-path push notified navigation");

console.log("TS_NATIVE_UI_ROUTER_PRELOAD_IS_NOT_NAVIGATION_DONE");
