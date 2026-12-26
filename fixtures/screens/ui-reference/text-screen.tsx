import { type UINode } from "@meedwire/ts-native-ui";

// Tela 4: texto. Quebra de linha com inline no meio, h1-h3, reticencias, alinhamentos.
export function TextScreen(): UINode {
  return (
    <div id="text-screen" className="screen">
      <h1 id="t-h1" className="h1">Titulo um</h1>
      <h2 id="t-h2" className="h2">Titulo dois</h2>
      <h3 id="t-h3" className="h3">Titulo tres</h3>
      <p id="t-para" className="para">
        Este paragrafo e longo o bastante para quebrar em varias linhas, com <strong id="t-strong">uma parte em negrito</strong> no meio da linha,
        <em id="t-em"> outra em italico</em> logo depois e um <span id="t-span" className="mark">trecho em span</span> antes do fim.
      </p>
      <div id="t-clip" className="clip">Um texto bem comprido que nao cabe em duzentos pixels de largura</div>
      <div id="t-left" className="align-box align-left">esquerda</div>
      <div id="t-center" className="align-box align-center">centro</div>
      <div id="t-right" className="align-box align-right">direita</div>
    </div>
  );
}
