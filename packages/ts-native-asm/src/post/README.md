# post/ — passes pós-emissão sobre o texto asm (arm64; a alocação também em x86_64)

Reescrevem o TEXTO de uma função recém-fechada (`leaveFrame()` chama `runFramePostPass`, `index.ts`). Nada aqui conhece o
compilador, o emissor ou UI: a entrada é uma lista de linhas asm, a saída é a mesma lista com menos instruções.

| Arquivo | Papel |
|---|---|
| `arm64-parse.ts` | Parser de uma linha: registradores lidos/escritos (máscara x0..x30), fluxo, efeito na pilha. Forma não modelada => `reject` (a função inteira fica intacta). |
| `cfg-liveness.ts` | CFG por função + vivacidade para trás; `splitTextFunctions` separa um `.s` inteiro (usado por `scripts/dev/asm-traffic.ts`). |
| `save-elim.ts` | Remove pares `str xR,[sp,#-16]!` ... `ldr xR,[sp],#16` (R em x9..x15) com R morto depois do restore. |
| `frame-access.ts` | Substitui endereços temporários de slots por deslocamentos positivos a partir de SP. |
| `neighbours.ts` | Junta uma linha com a seguinte só pelo texto: duas gravações ou leituras vizinhas viram `stp`/`ldp`; ler o que acabou de ser gravado vira `mov` ou nada. |
| `register-allocation.ts` | Alocação por varredura linear: cada `temp()` é um registrador virtual próprio, e aqui ele recebe um físico ou uma posição no frame. Não conhece arquitetura. |
| `arm64-allocation.ts` | O que a alocação precisa saber do arm64 (`AllocationTarget`): virtuais são `x100` em diante. Cada linha é lida pela forma (virtuais na ordem em que aparecem, um rótulo só para os desvios): são poucos milhares por programa, e só elas passam pelo parser. |
| `x86_64-allocation.ts` | O mesmo para o x86_64: virtuais são `%v100` em diante. `Operation.implicit` são os registradores que a instrução usa sem escrever (`cl` no deslocamento, `rax`/`rdx` na divisão): nenhum virtual vivo mora neles ali. |
| `allocation-check.ts` | Verificador simbólico: prova que toda leitura encontra o valor que o builder pediu. |
| `index.ts` | Chaves e estatísticas (`postPassStats`). |

## Chaves

- `NTSC_ASM_POST=0` desliga tudo (`1` liga; o padrão está em `POST_ON_BY_DEFAULT`, `index.ts`).
- `NTSC_ASM_SAVE_ELIM=0` desliga a análise de pilha e os dois passes.
- `NTSC_ASM_FRAME_ACCESS=0` desliga apenas a conversão de endereços.
- `NTSC_ASM_NEIGHBOURS=0` desliga apenas a junção de linhas vizinhas.
- `NTSC_ASM_ALLOC=0` volta ao pool de temporários (o de armv7); `NTSC_ASM_ALLOC_CHECK=1` prova cada alocação (os testes e o fuzz ligam).
- `NTSC_ASM_POISON_DEAD=1` troca cada restore removido por `movz xR, #0xdead, lsl #48` (valor que não é ponteiro válido
  nem inteiro taggeado plausível): se a vivacidade estiver errada, o teste quebra em vez de passar por sorte.
- O comprimento de `lines` NUNCA diminui: o builder nomeia rótulos por `lines.length` (`.L_jump_zero_skip_<n>`), então
  encolher repetia nomes (link falhava com "symbol already defined"). A linha removida vira `""` e `emit()` as descarta.

## Valor pendente

Num frame com registradores virtuais, `push`/`pop`/`peekStack` do builder não mexem na pilha: cada valor pendente é um virtual, e a alocação decide
se ele fica num registrador ou no frame. Por isso a pilha está sempre alinhada numa chamada. `pushAligned`/`popAligned` são os que mexem de
verdade (argumentos na pilha). `pop` sem `push`, ou `push` sem `pop` no fim da função, é erro do compilador.

## Acesso a slots do frame no ARM64

Após a eliminação de salvamentos, o CFG conserva os índices originais. O passe
propaga a distância `D = x29 - sp` a partir de `mov x29, sp`. Cada push/pop
mantido desloca a distância em 16 bytes. Um restore envenenado não move SP.
Junções divergentes descartam a transformação da função. Antes do prólogo e
após perder a base de frame, a distância fica desconhecida.

Um acesso de 64 bits a `x29 - K` vira `[sp, #(D-K)]` apenas se o deslocamento
estiver entre 0 e 32760 e for múltiplo de 8. A sequência precisa ser contígua
e usar x16 como endereço. Quando K vem de uma constante em x16 ou x17, ela
precisa ser a instrução imediatamente anterior. Os temporários devem estar
mortos na saída e não podem ser o operando de dados. Nenhuma instrução do
padrão modifica flags. A pilha e as raízes salvas permanecem nas mesmas posições.

## Por que remover é seguro (cada condição é verificada; senão o par fica)

1. Casamento por pilha ABSTRATA (pushes + `sub/add sp`): junção com pilhas diferentes => função inteira intacta.
2. O restore escreve o MESMO registrador do push e R não é lido depois dele em nenhum caminho. É um ponto fixo
   otimista: um push removido deixa de LER R, o que mata o par anterior da cadeia (o restore de um grupo alimenta o push
   do grupo seguinte).
3. Nenhum `[sp,#imm]`/`add xD, sp, #imm` no trecho alcança o slot ou memória abaixo dele (remover o push desloca sp em 16).
   Acesso dentro de área alocada DEPOIS do push (`sub sp,#N` + `str [sp,#k]`, k < N) é seguro.
4. Regra I2 do GC (marcação exata por objeto, ponteiro interior não retém): se existe D derivado de R
   (`add|sub|orr|eor|and xD, R, ...`, propagado por cópias) e D continua vivo através de uma chamada do trecho (inclusive
   por save/restore), R fica.
5. `add sp,sp,#16` que descarta o slot sem `ldr` bloqueia o par; `mov sp, x29` volta ao nível do `mov x29, sp`.
6. `setjmp`/`longjmp`: o segundo retorno é o mesmo ponto do CFG; o par removido não é relido. Fixture `_try_setjmp`.

## Auditoria de ABI (2026-12-12, app de pedidos, 4.494 funções do `.s`)

Método: `bun run scripts/dev/asm-traffic.ts <.s> --audit` — vivacidade de entrada, escrita de callee-saved e leitura após `bl`,
com os pushes de x9..x15 fora da conta (salvar lixo de registrador não inicializado não é leitura do chamador).

- **Preservam x19..x28:** todas. 4.463 funções modeladas: 0 escrevem x19..x28 sem salvar. As 31 helpers asm à mão que o
  parser não modela (`_ntsc_strcat`, `_ntsc_strslice`, `_ntsc_string_from_*`, `_ntsc_number_{add,sub,mul,div,mod,ge,le,gt,lt}_runtime`,
  `_ntsc_value_strict_eq_runtime`, `_ntsc_apply_call`, `_ntsc_gc_query_stack_bounds`, `_ntsc_gc_page_alloc`, ...) salvam
  com `str/stp x19.., [sp,#off]` (frame `stp x29,x30,[sp,#-N]!`) e restauram; conferido escrita a escrita.
- **Leem x9..x15 como argumento implícito:** NENHUMA função modelada. Ponto de extensão para o dia em que existir:
  `buildFunction(lines, { implicitUses: Map<callee, máscara> })` soma a máscara aos usos do `bl` (teste `argumento implicito`).
- **Devolvem valor em x9..x15:** um helper, `L_ntsc_value_string_order` (resultado em **x9**), chamado SÓ por
  `_ntsc_number_{ge,le,gt,lt}_runtime` (asm à mão, fora do passe).
- **Achado fora do escopo (já existe sem o passe):** em `__ntsc_fn___ntui_owner_track_box` (e irmãs, "typed_store_shape"), o
  caminho lento chama `bl _ntsc_set_property` e, na junção `.L_typed_store_shape_done_*`, lê **x10** (o valor atribuído, que
  só o caminho rápido preserva). Hoje só serve de valor da expressão de atribuição; registrado em KNOWN_ISSUES.
- **Funções que o passe NÃO toca** (rejeitadas pelo parser, intactas): 31 helpers asm com frame `stp x29,x30,[sp,#-N]!`
  (N != 16), `_ntsc_apply_call` (`sub sp,sp,x11`, `str x15,[sp,x13,lsl #3]`), `_ntsc_trap_uncaught_exception` (`svc`),
  e frames > 4095 bytes cuja constante não está a 6 linhas do `sub sp,sp,x16`.

## Alocação de registradores

Dois valores nunca disputam o mesmo nome, por mais que o emissor segure ou solte fora de ordem: o defeito "pool cheio devolve registrador vivo" não
existe aqui. O que vive através de uma chamada vai para x19..x28 ou para o frame, e o GC varre os dois. Um registrador derivado de outro (ponteiro para
dentro do objeto) mantém o de origem vivo (`derives`).

Formas que o parser não aceita com registrador virtual (`sub sp, sp, xN`, `mov xN, x29`) param a compilação com erro, em vez de gerar código duvidoso.

`branches.ts` escreve cada desvio condicional na forma longa (alcance de 1 MB no arm64) e `foldFarBranches` a encurta no fim, quando o alvo está perto;
também tira o salto para a linha seguinte.

Prova por programas aleatórios: `bun scripts/fuzz/run.ts [semente] [quantos]` compara O0 e O2 com o Bun; o que diverge fica em `.cache/fuzz`, e
`scripts/fuzz/reduce.ts` o diminui.
