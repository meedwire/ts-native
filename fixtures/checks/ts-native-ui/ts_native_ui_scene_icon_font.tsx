import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { ICONS } from "../../assets/fonts/icons.bake.ts";

// Icons of a font (Material Icons: 1 em each), by the `content` of a class and by the letter itself.
describeScene("IconFont", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 120, density: 1 }, backend: "software-reference" });
  scene.fonts([{ path: "fonts/icons.woff2", bake: ICONS }]);
  scene.html(`
    <div class="row"><i id="home" class="ic ic-home"></i></div>
    <div class="row"><i id="star" class="ic ic-star"></i></div>
    <div class="row"><i id="two" class="ic">\ue88a\ue838</i></div>
  `);
  scene.css(`
    @font-face { font-family: "Icons"; src: url("fonts/icons.eot"); src: url("fonts/icons.woff2") format("woff2"); }
    .row { display: block; height: 32px; background: #ffffff; }
    [class*="ic-"]::before { font-family: Icons; }
    .ic { display: inline-block; font: normal normal normal 32px/1 Icons; color: #0000ff; }
    .ic-home::before { content: "\\e88a"; }
    .ic-star { --icon: "\\e838"; }
    .ic-star::before { content: var(--icon); }
  `);
  scene.expectLayout("#home").toMatchBox({ x: 0, y: 0, width: 32, height: 32 });
  scene.expectLayout("#star").toMatchBox({ x: 0, y: 32, width: 32, height: 32 });
  scene.expectLayout("#two").toMatchBox({ x: 0, y: 64, width: 64, height: 32 });
  // The roof of the house, the middle of the star, and the corners, where neither has ink.
  scene.expectPixel(16, 10).toBeColor("#0000ff");
  scene.expectPixel(16, 48).toBeColor("#0000ff");
  scene.expectPixel(48, 80).toBeColor("#0000ff");
  scene.expectPixel(2, 2).toBeColor("#ffffff");
  scene.expectPixel(2, 62).toBeColor("#ffffff");
});

const icon = signal("home"), look = signal("mi"), typed = signal("");

// The same by the name of the icon, a ligature of the font: one letter while the style has ligatures, and always the name for who reads it.
describeScene("IconNames", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 120, density: 1 }, backend: "software-reference" });
  scene.fonts([{ path: "fonts/icons.woff2", bake: ICONS }]);
  scene.root(() => (
    <div>
      <div className="row"><i id="one" className={look.get()}>{icon.get()}</i></div>
      <div className="row"><i id="made" className={look.get() + " before"} /></div>
      <input id="field" className="mi" value={typed.get()} onInput={(e) => typed.set(e.value ?? "")} />
    </div>
  ));
  scene.css(`
    @font-face { font-family: "Icons"; src: url("fonts/icons.woff2") format("woff2"); }
    .row { display: block; height: 32px; background: #ffffff; }
    .mi { display: inline-block; font: normal normal normal 32px/1 Icons; color: #0000ff; }
    .apart { letter-spacing: 1px; }
    .asked { font-feature-settings: "liga"; }
    .plain { font-variant-ligatures: none; }
    .before::before { content: "home"; }
    #field { width: 200px; height: 32px; padding: 0; border: none; background: #ffffff; }
  `);
  scene.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 32, height: 32 });
  scene.expectLayout("#made").toMatchBox({ x: 0, y: 32, width: 32, height: 32 });
  scene.expectText("#one").toHaveLines([{ text: "home" }]);
  scene.expectPixel(16, 10).toBeColor("#0000ff");
  scene.expectPixel(16, 42).toBeColor("#0000ff");
  scene.expectPixel(2, 2).toBeColor("#ffffff");
  scene.action("a style without ligatures has the letters, and one with them the icon again", action => {
    look.set("mi apart");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 132, height: 32 });
    action.expectLayout("#made").toMatchBox({ x: 0, y: 32, width: 132, height: 32 });
    action.expectText("#one").toHaveLines([{ text: "home" }]);
    look.set("mi apart asked");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 33, height: 32 });
    look.set("mi plain");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 128, height: 32 });
    look.set("mi");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 32, height: 32 });
    action.expectLayout("#made").toMatchBox({ x: 0, y: 32, width: 32, height: 32 });
  });
  scene.action("another name is another icon", action => {
    icon.set("home_work");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 32, height: 32 });
    action.expectText("#one").toHaveLines([{ text: "home_work" }]);
    icon.set("star");
    action.expectPixel(16, 16).toBeColor("#0000ff");
    action.expectPixel(2, 30).toBeColor("#ffffff");
    icon.set("starhome");
    action.expectLayout("#one").toMatchBox({ x: 0, y: 0, width: 64, height: 32 });
  });
  scene.action("a field shows what is typed letter by letter", action => {
    typed.set("home");
    action.expectText("#field").toHaveLines([{ text: "home" }]);
    action.expectPixel(16, 74).toBeColor("#ffffff");
  });
});

console.log("TS_NATIVE_UI_SCENE_ICON_FONT_DONE");
