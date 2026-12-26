// No file here imports the JSX runtime: `jsxImportSource` of the tsconfig.json beside them says where it is.
import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { Fragment, Row } from "./parts.tsx";

const height = signal("low");
function grow(): void { height.set("high"); }

describeScene("JsxImportSource", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css("#one, #own { width: 100px; } #own { height: 10px; } .low { height: 20px; } .high { height: 50px; }");
  scene.root(() => (
    <>
      <Row name="one" className={height} onClick={grow}><b /><b /></Row>
      <Fragment name="own" />
    </>
  ));
  scene.expectLayout("#own").toMatchBox({ x: 0, y: 20, width: 100, height: 10 });
  scene.action("grow", action => {
    action.click("#one");
    action.expectLayout("#own").toMatchBox({ x: 0, y: 50, width: 100, height: 10 });
  });
});
console.log("JSX_IMPORT_SOURCE_DONE");
