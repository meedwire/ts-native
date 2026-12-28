import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";

const typed = signal(""), grows = signal("ab");

// Every way a textarea gets its size, against Chrome.
export default function App(): UINode {
  return (
    <div id="root">
      <textarea id="bare" />
      <textarea id="rows" rows={4} cols={30} value={"uma linha\noutra linha\n\nquarta"} />
      <textarea id="wide" rows={3} value="Um texto comprido que passa da largura da caixa e tem de quebrar em mais de uma linha, como no navegador." />
      <textarea id="hint" placeholder={"Dica em duas\nlinhas"} />
      <textarea id="typed" rows={5} value={typed} onInput={(event) => typed.set(event.value ?? "")} />
      <textarea id="grows" className="grows" value={grows} onInput={(event) => grows.set(event.value ?? "")} />
      <textarea id="bare-grows" className="grows" />
      <textarea id="grown" className="grows" value={"a\nb\nc\nd"} />
      <textarea id="fixed" value={"um\ndois\ntres\nquatro\ncinco\nseis"} />
      <div id="column"><textarea id="stretched" rows={1} value="na coluna" /></div>
      <div id="line">antes <textarea id="inline" rows={2} cols={10} value="meio" /> depois</div>
    </div>
  );
}
