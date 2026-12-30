import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { openWindow, signal, type AppWindow } from "@meedwire/ts-native-ui";
import { PageAndWindows, openWindowsInPage } from "@meedwire/ts-native-ui/windows-in-page";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `openWindow` where the system has one window, compiled: the window takes the whole screen, over the page, and shares its signals.
const ESCAPE = 9;
openWindowsInPage();

describeScene("A window where the system has only one", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #0000ff; }
    #tools { width: 200px; height: 160px; background: #00ff00; }
    .said { height: 0; margin: 0; }
  `);
  const orders = signal(0), closed = signal(0);
  const Tools = (props: { window: AppWindow }) => <div id="tools" onClick={() => { orders.set(orders.get() + 1); if (orders.get() === 2) props.window.close(); }} />;
  const Page = () => (
    <div id="page" onClick={() => { openWindow((window) => <Tools window={window} />, { title: "Tools", onClose: () => closed.set(closed.get() + 1) }); }}>
      <p className="said" id={`said${orders.get()}-${closed.get()}`} />
    </div>
  );
  scene.root(() => <PageAndWindows page={<Page />} />);
  scene.action("it opens over the whole page", action => {
    action.click({ x: 10, y: 10 });
    action.expectPixelToBeColor(1, 1, "#00ff00");
    action.expectPixelToBeColor(198, 158, "#00ff00");
    action.expectHitTestToBe({ x: 100, y: 80 }, "#tools");
  });
  scene.action("it closes itself", action => { action.click({ x: 10, y: 10 }); action.click({ x: 10, y: 10 }); });
  scene.expectPixel(100, 80).toBeColor("#0000ff");
  scene.expectLayout("#said2-1").toMatchBox({ x: 0, y: 0, width: 200, height: 0 });
  scene.action("Escape closes it", action => { action.click({ x: 10, y: 10 }); action.key(ESCAPE); });
  scene.expectPixel(100, 80).toBeColor("#0000ff");
  scene.expectLayout("#said2-2").toMatchBox({ x: 0, y: 0, width: 200, height: 0 });
});

console.log("TS_NATIVE_UI_WINDOWS_DONE");
