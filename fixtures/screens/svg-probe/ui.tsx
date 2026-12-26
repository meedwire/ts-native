import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Prova do host macOS para <img src="x.svg"> (scripts/ui-chrome.ts svg-probe): o provider embute os .svg
// citados no fonte, o motor rasteriza e o host sobe os pixels. #red = quadrado vermelho; #mono = currentColor (verde do CSS).
export default function App(): UINode {
  return (
    <div id="root">
      <img id="red" className="i" src="assets/square.svg" alt="red" />
      <img id="mono" className="i" src="assets/mono.svg" alt="mono" />
      <img id="big" className="i" src="assets/square.svg" alt="big" />
    </div>
  );
}
