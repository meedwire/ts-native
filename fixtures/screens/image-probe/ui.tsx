import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Prova do host macOS para <img> de arquivo real (scripts/ui-chrome.ts): 4x4 com um quadrante de cor distinta.
// `#m-load` (verde) acende no onLoad do #fill; `#m-err` (magenta) no onError do #missing; `#m-dens` mostra a densidade escolhida pelo srcset.
const loadedWidth = signal<number>(0);
const errorReason = signal<string>("");
function Markers(): UINode {
  return (
    <div id="markers">
      <div id="m-load" className={loadedWidth.get() === 4 ? "m on" : "m"}></div>
      <div id="m-err" className={errorReason.get() === "not-found" ? "m on" : "m"}></div>
    </div>
  );
}

export default function App(): UINode {
  return (
    <div id="root">
      <img id="fill" className="i" src="assets/quadrants-4x4.png" alt="fill" onLoad={(e) => { console.log("FIXTURE onLoad " + e.naturalWidth); loadedWidth.set(e.naturalWidth); }} />
      <img id="cover" className="i" src="assets/quadrants-4x4.png" alt="cover" />
      <img id="contain" className="i" src="assets/quadrants-4x4.png" alt="contain" />
      <img id="round" className="i" src="assets/quadrants-4x4.png" alt="round" />
      <img id="missing" className="i" src="assets/nao-existe.png" alt="falhou" onError={(e) => { console.log("FIXTURE onError " + e.reason); errorReason.set(e.reason); }} />
      <img id="remote" className="i" src="https://exemplo.invalid/a.png" alt="rede" />
      <img id="dens" src="assets/quadrants-4x4.png" srcset="assets/quadrants-4x4.png 1x, assets/quadrants-4x4.png 2x" alt="dens" />
      <Markers />
    </div>
  );
}
