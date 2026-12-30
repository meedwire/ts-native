import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { AppBar, WindowControls, signal } from "@meedwire/ts-native-ui";
import { appWindow } from "@meedwire/ts-native-ui/app-window";
import { registerBarHost, setBarRoom, setMaximized } from "@meedwire/ts-native-ui/app-bar";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// The bar of the app, compiled: what the system has of it is left free, and the buttons of the window are there only where it draws none.
const told: string[] = [];
registerBarHost({
  shown: (on): void => { told.push(on ? "on" : "off"); },
  minimize: (): void => { told.push("minimize"); },
  toggleMaximize: (): void => { told.push("maximize"); },
  close: (): void => { told.push("close"); },
}, true);
setBarRoom(70, 0);

describeScene("The bar of the app", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 400px; height: 160px; background: #0000ff; }
    .ntui-app-bar { display: flex; }
    .ntui-window-controls { display: flex; margin-left: auto; }
    .ntui-window-control { width: 40px; padding: 0; border: 0; }
    .top { height: 40px; background: #00ff00; }
    #menu { width: 50px; height: 40px; }
    #gone { width: 10px; height: 10px; }
  `);
  const shown = signal(true);
  const Top = () => <AppBar className="top"><div id="menu" onClick={() => appWindow.minimize()} /><WindowControls className="buttons" /></AppBar>;
  scene.root(() => (
    <div id="page">
      {shown.get() ? <Top /> : null}
      <div id="gone" onClick={() => { shown.set(false); setMaximized(true); }} />
    </div>
  ));
  scene.expectLayout("#menu").toMatchBox({ x: 70, y: 0, width: 50, height: 40 });
  scene.expectLayout(".buttons").toMatchBox({ x: 280, y: 0, width: 120, height: 40 });
  scene.expectPixel(200, 20).toBeColor("#00ff00");
  scene.action("what is in the bar is of the page", action => { action.click({ x: 80, y: 20 }); });
  scene.action("without a bar the window has its own", action => { action.click({ x: 5, y: 45 }); });
  scene.expectPixel(200, 20).toBeColor("#0000ff");
});

console.log("told " + told.join(" ") + " full " + String(appWindow.maximized));
console.log("TS_NATIVE_UI_APP_BAR_DONE");
