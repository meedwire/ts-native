import { type UINode } from "@meedwire/ts-native-ui";

// Tela 5: a mesma tela em 360x640, 768x1024 e 1280x800 (flex-wrap, grid, min/max-width, @media).
export function LayoutScreen(): UINode {
  return (
    <div id="layout-screen" className="screen">
      <h1 className="title">Layout</h1>
      <div id="cards" className="cards">
        <div id="card-1" className="card">Um</div>
        <div id="card-2" className="card">Dois</div>
        <div id="card-3" className="card">Tres</div>
        <div id="card-4" className="card">Quatro</div>
      </div>
      <div id="grid" className="grid">
        <div id="cell-1" className="cell" />
        <div id="cell-2" className="cell" />
        <div id="cell-3" className="cell" />
        <div id="cell-4" className="cell" />
      </div>
      <div id="wide-only" className="wide-only panel">So aparece em tela larga</div>
    </div>
  );
}
