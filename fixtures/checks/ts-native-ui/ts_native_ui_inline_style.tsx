import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { Pressable, Text, View, TextInput } from "@meedwire/ts-native-ui-react-native";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

for (const width of [360, 800]) {
  describeScene("InlineStyle" + width, scene => {
    scene.env({ platform: "macos", viewport: { width, height: 240, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(".column { display:flex; flex-direction:column; } .card { background-color:#999999; }");
    let presses = 0;
    let edited = "";
    scene.root(() => (
      <View className="column" style={{ width: 300, height: 220, padding: 10 }}>
        <Pressable testID="card" className="card" onPress={() => { presses += 1; }} style={{
          width: 100, height: 40, backgroundColor: "#ffffff",
          ":hover": { backgroundColor: "#111111" },
          ":active": { backgroundColor: "#ff0000" },
          "@media (min-width: 700px)": { width: 200 },
        }}>
          <Text>Toque</Text>
        </Pressable>
        <div id="times" style={{ fontSize: 20, lineHeight: 1.5 }}>Linha</div>
        <Text nativeID="pixels" style={[{ lineHeight: 30 }, { lineHeight: 24 }]}>Linha</Text>
        <TextInput nativeID={"field" + width} style={{ width: 150, height: 40 }} onChangeText={text => { edited = text; }} />
      </View>
    ));
    scene.action("base", action => {
      action.expectLayoutToMatchBox("#card", { x: 10, y: 10, width: width >= 700 ? 200 : 100, height: 40 });
      action.expectPaintToContainCommands([{ op: "drawRect", selector: "#card", color: "#ffffff" }]);
    });
    // Num elemento o número é quantas vezes a fonte, como no React; nos componentes do React Native são pixels.
    scene.action("altura da linha", action => {
      action.expectLayoutToMatchBox("#times", { x: 10, y: 50, width: 300, height: 30 });
      action.expectLayoutToMatchBox("#pixels", { x: 10, y: 80, width: 300, height: 24 });
    });
    scene.action("hover", action => {
      action.hover("#card");
      action.expectPaintToContainCommands([{ op: "drawRect", selector: "#card", color: "#111111" }]);
    });
    scene.action("active", action => {
      action.press("#card");
      action.expectPaintToContainCommands([{ op: "drawRect", selector: "#card", color: "#ff0000" }]);
      action.release();
      action.pointerLeave();
    });
    scene.action("input", action => {
      action.click("#card");
      // a de antes (press + release) e esta
      if (presses !== 2) throw new Error("onPress");
      action.click("#field" + width);
      action.type("abc");
      if (edited !== "abc") throw new Error("onChangeText " + edited);
    });
  });
}
console.log("INLINE_STYLE_DONE");
