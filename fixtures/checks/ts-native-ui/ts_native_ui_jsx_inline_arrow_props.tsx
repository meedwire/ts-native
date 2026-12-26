import { console } from "native:console";
import { signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Arrow INLINE em prop de JSX — `onClick={() => ...}` — com dispatch real.
//
// Compilar nao prova nada aqui: o que quebra nesta familia e a CAPTURA. Duas
// instancias do mesmo componente criam duas closures, cada uma tem que enxergar
// a prop da SUA instancia. Se as duas compartilharem o ultimo valor (ou o
// primeiro), clicar em "b" seleciona "a" e ninguem percebe ate o campo.
const chosen = signal<string>("none");


interface ItemProps {
  id: string;
  label: string;
}

function Item(props: ItemProps): UINode {
  return (
    <div id={props.id} className="item" value={props.label} onClick={() => chosen.set(props.id)} />
  );
}

describeScene("JsxInlineArrowProps", (scene) => {
  scene.root(() => (
    <div id="root">
      <Item id="a" label="A" />
      <Item id="b" label="B" />
      {/* arrow inline COM parametro de evento, no elemento intrinseco */}
      <div
        id="counter"
        value="contador"
        onClick={(event: UIPointerEvent) => {
          event;
          chosen.set("evento");
        }}
      />
      <div id="echo" value={chosen} />
    </div>
  ));

  scene.css(`
    #root { display: flex; flex-direction: column; width: 200px; }
    .item { width: 200px; height: 40px; }
    #counter { width: 200px; height: 40px; }
    #echo { width: 200px; height: 40px; }
  `);

  scene.action("clica na segunda instancia", (action) => {
    action.click("#b");
    action.expectDispatch().toMatch({
      handled: true,
      handler: "onClick",
      target: "#b",
      currentTarget: "#b",
    });
    // A prova: "b", nao "a". Cada arrow ficou com a prop da sua instancia.
    action.expectText("#echo").toHaveLines([{ text: "b" }]);
  });

  scene.action("clica na primeira instancia", (action) => {
    action.click("#a");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#a" });
    action.expectText("#echo").toHaveLines([{ text: "a" }]);
  });

  scene.action("arrow inline com parametro de evento", (action) => {
    action.click("#counter");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#counter" });
    // Prova que a arrow com PARAMETRO de evento tambem roda de verdade.
    action.expectText("#echo").toHaveLines([{ text: "evento" }]);
  });
});

console.log("TS_NATIVE_UI_JSX_INLINE_ARROW_PROPS_DONE");
