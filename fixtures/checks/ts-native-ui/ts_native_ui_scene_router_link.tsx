// Link: montar nao navega nem avisa; o toque troca o endereco uma vez e a pagina segue o endereco.
import { console } from "native:console";
import { Link, back, registerNavigationCallback, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

let told = 0;
registerNavigationCallback(() => { told += 1; });

function Page(): UINode {
  const where = usePathname();
  return (
    <div id="page">
      <div id="where">{where}</div>
      {where === "/" ? <Link id="go" href="/orders" preload={true}>Orders</Link> : <div id="orders">orders page</div>}
    </div>
  );
}

describeScene("RouterLink", scene => {
  scene.env({ viewport: { width: 240, height: 120, density: 1 } });
  scene.css(`div, a { display: block; font-size: 16px; line-height: 20px; } #go { height: 40px; background-color: #16a34a; }`);
  scene.root(() => <Page />);
  scene.expectText("#where").toHaveLines([{ text: "/" }]);
  scene.expectText("#go").toHaveLines([{ text: "Orders" }]);
  if (told !== 0) throw new Error("mounting a link told of a navigation");

  scene.action("the link navigates once", action => {
    action.click("#go");
    action.expectText("#where").toHaveLines([{ text: "/orders" }]);
    action.expectText("#orders").toHaveLines([{ text: "orders page" }]);
    if (told !== 1) throw new Error("the link told of " + told + " navigations");
  });
  scene.action("back returns to the page before", action => {
    back();
    action.expectText("#where").toHaveLines([{ text: "/" }]);
    action.expectText("#go").toHaveLines([{ text: "Orders" }]);
  });
});

console.log("TS_NATIVE_UI_SCENE_ROUTER_LINK_DONE");
