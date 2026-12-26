import { type UINode } from "@meedwire/ts-native-ui";

// Tela 7: efeitos. Gradiente, sombra, borda arredondada com recorte, opacity, transform, z-index sobreposto.
export function EffectsScreen(): UINode {
  return (
    <div id="effects-screen" className="screen">
      <h1 className="title">Efeitos</h1>
      <div className="fx">
        <div id="fx-grad" className="fx-grad" />
        <div id="fx-shadow" className="fx-shadow" />
        <div id="fx-clip" className="fx-clip"><div id="fx-clip-child" className="fx-clip-child" /></div>
        <div id="fx-opacity" className="fx-opacity" />
        <div id="fx-rotate" className="fx-rotate" />
        <div id="fx-stack" className="fx-stack">
          <div id="fx-stack-a" className="fx-stack-a" />
          <div id="fx-stack-b" className="fx-stack-b" />
        </div>
      </div>
    </div>
  );
}
