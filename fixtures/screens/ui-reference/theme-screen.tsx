import { signal, type UINode } from "@meedwire/ts-native-ui";

// Tela 6: tema por classe na raiz (`dark` fica no App), contador com signal e uma nota 100% estatica.
export const escuro = signal<boolean>(false);
const contador = signal<number>(0);

function alternarTema(): void {
  escuro.set(!escuro.get());
}

function mais(): void {
  contador.set(contador.get() + 1);
}

function menos(): void {
  contador.set(contador.get() - 1);
}

export function ThemeScreen(): UINode {
  return (
    <div id="theme-screen" className="screen">
      <h1 className="title">Estado e tema</h1>
      <div id="toggle-theme" className="btn" onClick={alternarTema}>Alternar tema</div>
      <div id="panel" className="panel">
        <div className="counter-row">
          <div id="minus" className="btn" onClick={menos}>-</div>
          <div id="count" className="counter">{contador.get()}</div>
          <div id="plus" className="btn" onClick={mais}>+</div>
        </div>
      </div>
    </div>
  );
}

export function StaticScreen(): UINode {
  return (
    <div id="static-screen" className="screen">
      <h1 className="title">Estatica</h1>
      <div id="static-note" className="static-note">Esta tela nao le nenhum signal.</div>
    </div>
  );
}
