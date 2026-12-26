import { console } from "native:console";

// Reprodutor de compilador GENÉRICO (independente de ts-native-ui), extraído
// de um crash real encontrado em pos-fix-20260905 (ver
// git show 771f624a:artifacts/pos-fix-20260905/cause.md §4). Não é erro de uso: em TypeScript,
// um parâmetro com tipo estrutural ({ bounds: {...} }) aceita QUALQUER valor
// que tenha PELO MENOS esses campos — subtipagem estrutural válida, dublê da
// mesma família já documentada em project_shape_slot_union_misread.md /
// project_structural_subtype_slot_miscompile.md (causa geral em aberto).
//
// Cenário: uma interface GRANDE com vários campos ANTES de `bounds`/
// `clipBounds` (imitando HitTestEntry: index/depth/order/parentIndex/node/
// tagName/idText/classNameText/bounds/clipBounds/...). Uma função recebe um
// parâmetro com um tipo estrutural MENOR contendo só `bounds`/`clipBounds`. Se
// o compilador computar o offset de `bounds` a partir do tipo DECLARADO do
// parâmetro (que só tem 2 campos) em vez do shape REAL do valor passado (que
// tem 8 campos antes), a leitura cai no slot errado.

interface Rect { x: number; y: number; width: number; height: number; }

interface BigHitEntry {
  index: number;
  depth: number;
  order: number;
  parentIndex: number;
  node: number;
  tagName: string;
  idText: string;
  classNameText: string;
  bounds: Rect;
  clipBounds: Rect;
}

function makeBigEntry(seed: number): BigHitEntry {
  return {
    index: seed,
    depth: seed + 1,
    order: seed + 2,
    parentIndex: seed + 3,
    node: seed + 4,
    tagName: "div",
    idText: "entry-" + seed,
    classNameText: "cls-" + seed,
    bounds: { x: seed + 10, y: seed + 11, width: seed + 12, height: seed + 13 },
    clipBounds: { x: seed + 20, y: seed + 21, width: seed + 22, height: seed + 23 },
  };
}

// Tipo estrutural ESTREITO — TS válido para receber qualquer valor com pelo
// menos estes 2 campos, incluindo um BigHitEntry inteiro.
function readNarrowBounds(entry: { bounds: Rect; clipBounds: Rect }): number {
  const bx = entry.bounds.x;
  const cx = entry.clipBounds.x;
  return bx + cx;
}

const big = makeBigEntry(100);
console.log("about-to-call-narrow");
const sum = readNarrowBounds(big);
console.log("NARROW_RESULT sum=" + sum + " expectedBx=" + big.bounds.x + " expectedCx=" + big.clipBounds.x);
if (sum !== big.bounds.x + big.clipBounds.x) {
  console.log("STRUCTURAL_SHAPE_SLOT_MISMATCH got=" + sum + " want=" + (big.bounds.x + big.clipBounds.x));
} else {
  console.log("STRUCTURAL_SHAPE_SLOT_OK");
}
console.log("done");
