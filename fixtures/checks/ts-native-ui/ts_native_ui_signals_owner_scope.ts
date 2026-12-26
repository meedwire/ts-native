import { console } from "native:console";
import { computed, effect, newOwnerScope, ownsSomething, reactive, releaseOwnerScope, runOwned, signal, type OwnerScope } from "@meedwire/ts-native-ui";

// O que e criado durante uma execucao e dela: liberar o dono encerra tudo e desassina das fontes.
const source = signal(1);
const other = signal(10);
const baseSource = source.cell.reactions.length;
const baseOther = other.cell.reactions.length;

function check(label: string, ok: boolean): void {
  if (!ok) throw new Error("FALHOU: " + label);
}
function sources(): string { return (source.cell.reactions.length - baseSource) + "," + (other.cell.reactions.length - baseOther); }

// 1) N criar e liberar volta ao ponto de partida.
let effectRuns = 0;
for (let round = 0; round < 200; round++) {
  const scope = newOwnerScope();
  runOwned((): void => {
    const a = computed(() => source.get() + 1);
    const b = reactive(() => a.get() * other.get());
    effect(() => { effectRuns += b.get() > 0 ? 1 : 0; });
  }, scope);
  check("o dono sabe que tem algo", ownsSomething(scope));
  if (round % 2 === 0) source.set(source.get() + 1);
  releaseOwnerScope(scope);
  check("o dono fica vazio", !ownsSomething(scope));
}
check("assinantes voltam: " + sources(), sources() === "0,0");

// 2) O efeito de um dono liberado nao roda mais.
const runsBefore = effectRuns;
source.set(source.get() + 1);
check("efeito liberado nao roda", effectRuns === runsBefore);

// 3) Um dono vivo continua reagindo; o que nao tem dono nunca e liberado.
const liveScope = newOwnerScope();
const live = runOwned(() => computed(() => source.get() * 2), liveScope).value;
const global = computed(() => other.get() + 1);
const beforeSet = live.get();
source.set(source.get() + 1);
check("computed vivo atualiza", live.get() === beforeSet + 2);
releaseOwnerScope(liveScope);
const afterRelease = live.get();
source.set(source.get() + 1);
check("computed liberado congela", live.get() === afterRelease);
other.set(20);
check("global segue vivo", global.get() === 21);

// 4) O que um computed cria ao rodar e dele: rodar de novo libera o da vez anterior, e liberar o dono libera tudo.
const toggle = signal(0);
const branch = newOwnerScope();
runOwned((): void => {
  reactive(() => {
    const t = toggle.get();
    const inner = computed(() => t + source.get());
    return inner.get();
  });
}, branch);
const one = sources();
for (let flip = 1; flip < 50; flip++) toggle.set(flip);
check("ramo refeito nao acumula: " + sources(), sources() === one);
releaseOwnerScope(branch);
check("o ramo sai com o dono: " + sources(), sources() === "0,1");

// 5) Um sinal puro tambem conta: quem o criou tem que ficar para ele valer entre uma execucao e outra.
const plain: OwnerScope = newOwnerScope();
runOwned(() => signal(5), plain);
check("sinal puro tem dono", ownsSomething(plain));

console.log("TS_NATIVE_UI_SIGNALS_OWNER_SCOPE_DONE");
