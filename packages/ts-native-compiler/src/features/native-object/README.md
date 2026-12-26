# native:object

Um objeto do sistema (Objective-C, e Java no Android) como valor de TypeScript, devolvido quando ninguém mais o usa. É a base das classes que
`apple:` e `android:` geram; não há import `native:object`.

## Regra

Todo membro de uma classe que estende `NativeObject` e devolve um objeto cria uma caixa nova, dona de **uma** referência. Quem a devolve é decidido na
compilação, pelo checker (`ownership.ts`):

| Onde o valor vai | Quem devolve |
| --- | --- |
| só é usado: local, temporário, argumento de função conhecida que só o usa | o bloco que o criou, ao terminar, também com `return`, `break` e exceção |
| instrução solta no nível do módulo | a própria instrução |
| campo, lista, variável de módulo, captura, retorno, gerador | o coletor, quando ninguém mais alcança a caixa |
| `async` | igual ao resto: o bloco espera o `await` |

Na dúvida o valor "escapa": viver mais nunca é erro de memória. Num executável, que não tem coletor, o que escapa vive até o programa acabar, como todo
objeto de TypeScript nele.

## Peças

- `ownership.ts`: a análise. `parser/ownership.ts`: o vocabulário do plano e o `try/finally` que o lowering escreve.
- `runtime/object.ts`: a classe. Usar o objeto depois de devolvido lança erro em vez de ler memória morta.
- `runtime/reference.<alvo>.ts`: como o sistema solta, segura e conta uma referência.
- `runtime/kept.ts`: só em biblioteca (app). Vigia as caixas que escapam (`ntsc_gc_watch` em `runtime/gc/kernel.ts`) e devolve a referência das que
  morreram, fora da coleta. O número de objetos vivos também pede coleta (4.096; força ao dobro), porque a memória que eles seguram está fora do heap.
- `runtime/system.ts`: o programa que só guarda referências, sem objeto da classe (o host que recebe a Activity): entra só a máquina do Java.

## Java

Uma caixa guarda uma referência **global**: vale em qualquer thread e não depende da chamada em que nasceu. `ownReference` troca a local que o JNI devolve
pela global e solta a local na hora, então o limite de locais nunca chega. O limite de globais (51.200, passou disso o Android derruba o processo) é o
motivo da contagem em `kept.ts`. A máquina vem de `features/jni/runtime/vm.ts`, a mesma do runtime de rede: uma `JNI_OnLoad` por biblioteca.

## Limites

- Só a thread do programa toca numa caixa. Para outra thread vai uma referência própria (`retain`), que ela devolve.
- O coletor lê a pilha como ela está: uma palavra velha pode segurar um objeto até o trecho ser reescrito. Isso não cresce com o uso.

## Provas

`fixtures/checks/native-object/`: `native_object_lifetime` (21 formas de escopo), `native_object_concurrent` (100 mil chamadas com o sistema chamando de
volta, 100 mil entregues a outra thread, `await`) e `native_object_kept` (100 mil por caso com coletor), esta em `ownership.test.ts`.
No Android, `native_object_java` (100 mil por caso, sobra máxima medida: 2 objetos) roda no ART de um aparelho ou emulador:
`bun scripts/android/run-on-art.ts fixtures/checks/native-object/native_object_java.ts --serial=<aparelho>`.
