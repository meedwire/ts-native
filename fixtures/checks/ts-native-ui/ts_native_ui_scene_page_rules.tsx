import { console } from "native:console";
import { oneNode, signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `html`, `body` and `:root`: the font and the variables of the app, `rem`, the box of the page and the color of the window, that body gives where
// the page does not reach. Against Chrome in `fixtures/screens/page-rules`.
describeScene("ScenePageRules", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 300, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css(`
    :root { --wide: 5rem; font-size: 10px; color: #00ff00; }
    body { padding: 10px; min-height: 50vh; background: #102030; font-size: 2rem; }
    body > #card { width: var(--wide); height: 1em; background: currentColor; }
    div > #card { width: 1px; }
    #more { height: 10px; background: #ff0000; }
  `);
  const more = signal(false);
  const App = () => oneNode([
    <div key="card" id="card" onClick={() => more.set(true)} />,
    more.get() ? <div key="more" id="more" /> : "",
  ]);
  scene.root(() => <App />);
  scene.action("the page and the window have what body says", action => {
    action.expectLayout("#card").toMatchBox({ x: 10, y: 10, width: 50, height: 20 });
    action.expectPixel(30, 20).toBeColor("#00ff00");
    action.expectPixel(5, 5).toBeColor("#102030");
    action.expectPixel(100, 290).toBeColor("#102030");
  });
  scene.action("and keep it when the app changes", action => {
    action.click("#card");
    action.expectLayout("#more").toMatchBox({ x: 10, y: 30, width: 180, height: 10 });
    action.expectPixel(100, 290).toBeColor("#102030");
  });
});
console.log("SCENE_PAGE_RULES_DONE");
