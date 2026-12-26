// App de UI sem NENHUM provedor de modulos virtuais declarado.
//
// Antes da trava isto compilava calado: `Built:` impresso, exit 0 e um binario
// so de runtime, sem bridge de app e sem nada na tela. Esta fixture existe para
// que a compilacao FALHE com a mensagem que nomeia o package.json consultado.
import "./app.css";

export default function App() {
  return <div class="root">ola</div>;
}
