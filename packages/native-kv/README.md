# native-kv

Valores por chave, num arquivo que só cresce com o que mudou. Mudar uma chave custa o tamanho dela, não o de tudo o que está guardado.

```ts
import { openKvAt } from "@meedwire/native-kv";

const box = openKvAt("/dados/loja.kv");          // num app: `createKv({ id: "loja" })`, de `native-app/storage`
box.set("tema", "escuro");                       // boolean, string, number, ArrayBuffer ou Uint8Array
box.getString("tema");                           // string | undefined; outro tipo guardado: TypeError com o nome da chave
box.getNumber("volume");  box.getBoolean("som");
box.getBuffer("logo");                           // ArrayBuffer | undefined, uma cópia
box.setObject("pedido/42", pedido);              // um objeto, como JSON
box.getObject<Pedido>("pedido/42");              // conferido contra Pedido; Pedido | undefined
box.contains("tema");  box.remove("tema");       // `remove` diz se havia
box.getAllKeys();  box.getAllKeys("pedido/");    // todas, ou as de um prefixo
box.clearAll();
const listener = box.addOnValueChangedListener((key) => redraw(key));
listener.remove();
box.importAllFrom(outro);                        // traz as chaves de outro `Kv`; diz quantas
box.trim();                                      // reescreve o arquivo agora, só com o que vale
box.id;  box.length;  box.byteSize;              // o nome, quantas chaves, bytes do arquivo
box.flush();  box.close();
box.lost;                                        // bytes do fim do arquivo que não deu para entender ao abrir; 0 é o normal
```

## Vindo do react-native-mmkv

A API é a de lá, sem os hooks. **O arquivo não é compatível:** o que o MMKV gravou não é lido aqui.

**Igual:** `set`, `getString`, `getNumber`, `getBoolean`, `getBuffer`, `contains`, `remove`, `getAllKeys`, `clearAll`, `trim`, `importAllFrom`,
`addOnValueChangedListener`, `id`, `length`, `byteSize`.

**Mudou:**

| Lá | Aqui |
| --- | --- |
| `createMMKV({ id })`, com id padrão sem ele | `createKv({ id, appId? })` de `native-app/storage`; o `id` é obrigatório, `appId` é para um programa que não é app |
| `existsMMKV(id)`, `deleteMMKV(id)` | `existsKv(id, appId?)`, `deleteKv(id, appId?)`; apagar fecha o que está aberto e leva o `.bad` e o `.new` |
| `set` de `ArrayBuffer` | também de `Uint8Array` |
| pedir um tipo diferente do guardado | lança `TypeError` com o nome da chave |
| objeto: `JSON.stringify` e `getString`, ou o hook | `setObject` e `getObject<T>`, conferido contra `T` |
| `getAllKeys()` | também `getAllKeys(prefixo)` |
| | `flush`, `close`, `lost` e `state()` (o armazenamento do `persist`) |

**Não tem** (passar a opção é erro de tipo):

| Lá | Por quê |
| --- | --- |
| `encryptionKey`, `encryptionType`, `encrypt`, `decrypt`, `recrypt`, `isEncrypted` | não há cifra; segredo vai em `native-secrets` |
| `mode`, `checkContentChanged` | um arquivo aberto é de um processo só |
| `readOnly`, `isReadOnly` | não há |
| `recoveryStrategy` | a recuperação é uma: o que foi lido inteiro fica, o resto vai para o `.bad` |
| `compareBeforeSet` | gravar o mesmo valor já não escreve nada |
| `size` | obsoleto lá; é o `byteSize` |
| `path` | a pasta é a do app; um arquivo em outro lugar é `openKvAt(caminho)` |
| `useMMKV` e os outros hooks | não há; há o `addOnValueChangedListener` |

## As peças, e quem depende de quem

| Arquivo | O que faz | Depende de |
| --- | --- | --- |
| `src/disk.ts` | o contrato `Disk` e o sistema que não tem | nada |
| `src/disk-posix.ts`, `src/disk.<sistema>.ts` | os bytes, em cada sistema | `disk.ts` |
| `src/record.ts` | um registro em bytes e de volta, com a conferência | `crc.ts` |
| `src/crc.ts`, `src/crc.<sistema>.ts` | o CRC-32: o do sistema (zlib no macOS, iOS e Android; ntdll no Windows), e em TypeScript no Linux e no Bun | nada |
| `src/kv.ts` | `kvOver(disk, id?): Kv`: abrir, gravar, recuperar, compactar | `disk.ts`, `record.ts` |
| `src/index.ts` | `openKvAt(path, id?)`, os tipos e o que o `native-app` usa (`openedAt`, `kvOver`, `diskAt`, `textImage`) | `kv.ts`, `disk.ts` |

## O que mais vale saber

- O texto é guardado em UTF-8: meio caractere (um `\ud800` sem par), em valor ou em chave, volta como `\ufffd`, já antes de reabrir. A chave como foi dada continua achando.
- `setObject` de `undefined` ou de uma função lança e nada é gravado.
- `importAllFrom` faz uma mudança por chave: se o disco recusar uma, as anteriores ficam e o erro chega a quem chamou.
- Um arquivo aberto é de um processo só: o segundo recebe erro ao abrir.
- `state()` é o armazenamento do `persist` de `native-store`: `createJSONStorage(() => box.state())`.

## Num app: `native-app/storage`

| | Arquivo, na pasta do app | O que guarda |
| --- | --- | --- |
| `openStore(nome)` | `<nome>.kv` | textos, pela API de sempre (`read`, `write`, `remove`, `keys`, `flush`) |
| `createKv({ id })` | `<id>.box` | o `Kv` inteiro |

O mesmo nome nos dois não se mistura: são dois arquivos. Os dois são sincronizados ao sair e ao perder o primeiro plano. O mesmo `id` é o mesmo `Kv`
enquanto está aberto; `existsKv(id)` diz se há o arquivo e `deleteKv(id)` fecha e apaga.

`openStore` difere do `Kv` numa coisa: quando o disco recusa uma gravação, ele não lança. O valor fica na memória, o erro sai no console e a gravação é tentada
de novo na próxima mudança ou no `flush` (que lança se continuar falhando). Na primeira abertura ele traz o `<nome>.json` das versões anteriores e **não o apaga**;
um `.json` que não dá para ler é renomeado para `<nome>.json.bad-<data>`.

`native-app` usa este pacote; este não usa o `native-app`, e não sabe o que é uma pasta de app nem uma tela.

## Medido

### Android

Redmi 2409BRN2CA (Helio G81, Android 16), 2026-12-29, executável compilado com `-O2`, o armazenamento da 0.0.5-beta (JSON reescrito inteiro) contra o
`Kv` de agora, no mesmo programa. Mediana; as duas rodadas em pares.

| | Antes | Agora |
| --- | --- | --- |
| mudar uma chave pequena entre 700, até o sistema receber | 11.605 / 11.941 µs | 15,9 / 16,5 µs |
| o mesmo, com `flush` a cada mudança | 11.605 / 11.941 µs | 616 / 648 µs |
| mudança pequena ao lado de 4,2 MB | 139 / 136 ms | 11,1 / 11,1 µs |
| abrir 4,2 MB em 23 chaves | 126 / 129 ms | 18,5 / 18,2 ms |
| abrir 4,2 MB e ler tudo | 126 / 129 ms | 106 / 106 ms |
| abrir 700 chaves pequenas (117 KB de arquivo) | 3,4 / 3,2 ms | 3,3 / 3,3 ms |
| abrir 700 chaves e ler todas | 3,8 / 3,8 ms | 7,4 / 7,4 ms |
| ler 700 chaves | 0,50 / 0,46 ms | 0,60 / 0,57 ms |

- **A primeira leitura de cada chave é o que ficou mais caro**, uns 6 µs: o texto só é decodificado quando pedido, e o JSON de antes já saía com todos
  prontos. Um app que abre e lê poucas chaves não sente.
- **Morte do processo**, com a API de agora: um programa que grava sem parar, uma chave de 3 KB e um número, morto de fora com `kill -9` em momentos ao acaso, 100
  vezes em `-O0` e 100 em `-O2`. Nenhuma gravação confirmada se perdeu e nenhum valor saiu misturado; uma vez sobrou um pedaço da gravação em curso, que foi
  cortado ao abrir. Num app com `createKv`, 30 toques e 10 paradas forçadas: os 30 estavam lá.
- O pior caso de uma mudança é a compactação: 24 a 26 ms na chave pequena entre 700 (95 em cada 100 ficam abaixo de 30 µs).

### Windows

Intel Core i7-8550U, Windows 11, SSD NVMe, 2026-12-29, o mesmo programa, compilado com `-O2`. Mediana; as duas rodadas em pares.

| | Antes | Agora |
| --- | --- | --- |
| mudar uma chave pequena entre 700, até o sistema receber | 7.332 / 6.144 µs | 8,3 / 7,2 µs |
| o mesmo, com `flush` a cada mudança | 7.332 / 6.144 µs | 4.050 / 3.545 µs |
| mudança pequena ao lado de 4,2 MB | 92 / 68 ms | 6,6 / 5,8 µs |
| abrir 4,2 MB em 23 chaves | 72 / 52 ms | 8,5 / 6,9 ms |
| abrir 4,2 MB e ler tudo | 72 / 52 ms | 66 / 47 ms |
| abrir 700 chaves pequenas (117 KB de arquivo) | 2,7 / 1,3 ms | 1,2 / 1,2 ms |
| abrir 700 chaves e ler todas | 2,0 / 1,4 ms | 4,0 / 2,8 ms |
| ler 700 chaves | 0,27 / 0,17 ms | 0,19 / 0,18 ms |

- A primeira rodada saiu mais lenta que a segunda nas duas implementações; compare dentro da mesma rodada.

### macOS e tamanho

Apple M1, macOS 26.5, 2026-12-29, `-O2`, o `openStore` de antes contra o de agora. Menor / mediana de 12 rodadas alternadas, com a máquina quase livre
(carga 4,5).

| | Antes | Agora |
| --- | --- | --- |
| mudar uma chave pequena entre 700, até o sistema receber | 1.075 / 1.204 µs | 7,2 / 7,4 µs |
| o mesmo, com `flush` a cada mudança | 1.075 / 1.204 µs | 36 / 42 µs |
| abrir 4,2 MB em 23 chaves | 46 / 59 ms | 1,5 / 2,6 ms |
| abrir 700 chaves pequenas (75 KB) | 2,2 / 2,4 ms | 1,5 / 1,6 ms |
| ler uma chave já lida | 149 / 152 ns | 170 / 173 ns |

- A leitura por `openStore` ficou uns 20 ns mais lenta; pelo `Kv` direto são 159 / 161 ns.
- No macOS o `flush` não garante queda de energia.
- **Tamanho no app**, exemplo `battery`, arm64, `-O2`, 2026-12-29 (KB de 1.000 bytes; no Android é o código compilado, antes de ligar):

| O que o app ganha com o armazenamento | Antes | Agora |
| --- | --- | --- |
| Android | 462 KB (128 com gzip) | 693 KB (192 com gzip) |
| macOS, arquivo ligado | 548 KB | 781 KB; 547 com a retirada da §670 |

  São uns 230 KB a mais nos dois sistemas, contra a meta de 20 KB do plano: **a meta não foi cumprida**. No macOS o compilador agora tira do binário o que o
  programa não alcança das classes da Apple (KNOWN_ISSUES §670), e o total volta para 547 KB; o armazenamento antigo cairia também, e não foi medido assim.
  Quem não importa `native-kv` nem `native-app` não paga: o programa sai idêntico, byte a byte.
- No Linux o CRC é o de TypeScript: só ele levou 92 ms nos 4,2 MB (compilado num Apple M1), então a meta de abrir em 40 ms não vale lá.
- A primeira abertura depois da atualização lê o `.json` e escreve o `.kv`: 48 / 63 ms para os 4,2 MB no M1. Acontece uma vez.

### O que falta

- **iPhone:** só no simulador, e antes da retirada da §670.
- **Tamanho no Android:** a retirada da §670 não vale lá; ligada só para medir, o pacote foi de 682 para 582 KB (195 → 163 com gzip). No código que abre o arquivo, a maior parte segue sem causa (§672).
- **Windows:** a tabela é de antes de a troca do arquivo passar a ser refeita quando outro processo o segura.

## O arquivo

Números em little-endian. O cabeçalho são 8 bytes: `4E 4B 56 01` ("NKV", versão 1) e quatro zeros reservados. Depois vêm os registros:

| Campo | Bytes | |
| --- | --- | --- |
| conferência | 4 | CRC-32 (o do zlib) de tudo o que vem depois dela no registro |
| tamanho do valor | 4 | sem sinal |
| tamanho da chave | 2 | em bytes UTF-8, de 1 a 65.535; 0 só em "apagar tudo" |
| tipo | 1 | 0 apagada, 1 texto, 2 número (f64), 3 booleano (1 byte), 4 bytes, 5 JSON, 6 apagar tudo |
| zero | 1 | reservado |
| chave, valor | | |

- **Abrir.** Lê uma vez. O primeiro registro cortado, com conferência errada ou de tipo desconhecido encerra a leitura: o que vem depois vai para `<arquivo>.bad`, o
  arquivo é cortado ali e `lost` diz quantos bytes foram. Menos de 8 bytes é arquivo vazio. Um cabeçalho que não é este manda o arquivo inteiro para o `.bad`.
  Abrir nunca lança por causa do conteúdo.
  Os valores só são decodificados quando lidos, o que passa esse custo para a primeira leitura de cada chave. Com o arquivo até 1 MB eles ficam no próprio
  bloco lido, que segue inteiro na memória enquanto algum valor não foi lido nem regravado; num arquivo maior cada um é copiado ao abrir.
- **Gravar.** Cada mudança é um `append` na hora; gravar o mesmo valor não escreve nada. Se o `append` lança, a memória fica como estava e o erro chega a quem chamou.
- **Compactar.** Quando os bytes que não valem mais passam dos que valem e de 64 KB, o que vale vai para um arquivo novo por `replace`. Se falhar, segue o velho.
  `trim()` faz o mesmo na hora, com qualquer sobra, e lança se o disco recusar.
- **Outro processo.** O arquivo é de quem o abriu primeiro: abrir de novo, no mesmo programa ou em outro, lança `is already open, here or in another process`.
  No Windows a compactação solta o arquivo por um instante; se outro programa o segura, a próxima gravação o toma de volta, e se ele mudou de tamanho nesse
  meio lança `was changed by another process while it was not held`, sem apagar o que o outro escreveu.
- **`flush`** é `fsync` (`FlushFileBuffers` no Windows). App morto não perde nada do que passou por `append`, com ou sem ele. Numa queda de energia
  pode-se perder o que veio depois do último `flush`; **no macOS e no iOS também o que veio antes**, porque ali o `fsync` entrega os bytes ao SSD sem
  obrigá-lo a esvaziar o próprio cache (isso é o `fcntl` `F_FULLFSYNC`, bem mais caro, que não é usado).
