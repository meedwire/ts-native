import { console } from "native:console";

// Reprodutor de compilador GENÉRICO (independente de UI), extraído de um
// SIGSEGV real em pos-fix-20260905 (ver git show 771f624a:artifacts/pos-fix-20260905/compiler-fix.md).
//
// Causa: `resolve-typed-layout-pass.ts` casa cada nó `MemberAccess` do IR com
// o `PropertyAccessExpression` correspondente no AST fonte por LOCALIZAÇÃO
// (linha:coluna) + PROFUNDIDADE (`irAccessDepth`), porque `a.b.c` inteiro
// colide no mesmo `loc` (a posição de início de `.b` e de `.c` é a mesma:
// a posição de `a`). Uma variável CAPTURADA por uma closure declarada ANTES,
// na MESMA função, é lida por um hop sintético de "unboxing" da célula
// compartilhada (`_env_local_N[0]`) que HERDA o `loc` da variável original mas
// NÃO existe no AST fonte. Contar esse hop sintético em `irAccessDepth`
// destrava um desalinhamento: o acesso intermediário (`.b`) passa a casar com
// o ÚLTIMO nó real da cadeia (`.c`) em vez do seu próprio, e herda o offset de
// campo de `.c` — a leitura seguinte então trata esse valor (um Value
// numérico, não um ponteiro) como objeto de heap.
//
// Padrão mínimo: capturar a variável numa closure ANTES do acesso encadeado
// de 2+ níveis, com esse acesso passado DIRETO como argumento de uma chamada
// (não atribuído a um `const` antes). Os campos de preenchimento (`pad0`/
// `pad1`) são necessários: sem eles, o campo final coincide em offset com o
// intermediário e o defeito fica invisível no valor observado.

interface Leaf {
  pad0: number;
  pad1: number;
  seq: number;
}
interface Node {
  leaf: Leaf;
}

function makeNode(seq: number): Node {
  return { leaf: { pad0: 0, pad1: 0, seq } };
}

function combine(count: number, seq: number): number {
  return count + seq;
}

function runLater(fn: () => number): number {
  return fn();
}

let failures = 0;
function check(label: string, got: number, want: number): void {
  if (got !== want) {
    failures += 1;
    console.log("divergente " + label + ": got=" + got + " want=" + want);
  }
}

function probeChainAsCallArgument(node: Node, count: number): number {
  const viaClosure = runLater(() => node.leaf.seq);
  const viaChainArgument = combine(count, node.leaf.seq);
  return viaChainArgument - viaClosure;
}

const node = makeNode(6);
check("chain-as-call-argument-after-capture", probeChainAsCallArgument(node, 10), 10);

if (failures === 0) {
  console.log("MEMBER_CHAIN_CALL_ARGUMENT_CLOSURE_CAPTURE OK");
} else {
  console.log("MEMBER_CHAIN_CALL_ARGUMENT_CLOSURE_CAPTURE FALHOU " + failures);
}
