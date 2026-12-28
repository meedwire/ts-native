# native-file-picker

A janela do sistema para a pessoa escolher arquivos, com uma API só no macOS, no Windows, no Android e no iOS.

```ts
import { FilePickerError, pickFile, pickFiles } from "@meedwire/native-file-picker";

const foto = await pickFile({ accept: "images", maxBytes: 5_000_000 });
if (foto !== null) enviar(foto.name, foto.type, foto.bytes);

const certificado = await pickFile({ accept: [".pfx", ".p12"] });
const texto = certificado?.base64();

const fotos = await pickFiles({ accept: "images" }); // uma ou mais
```

| | |
| --- | --- |
| `pickFile(opções?)` | `Promise<PickedFile \| null>` |
| `pickFiles(opções?)` | `Promise<PickedFile[] \| null>` |
| `accept` | `"images"`, ou extensões com o ponto, em qualquer caixa; sem ele, qualquer arquivo |
| `maxBytes` | o maior arquivo aceito, em bytes |
| `PickedFile` | `name` (sem pasta, com os acentos juntos: NFC), `type` (o que o sistema diz, ou `null`), `size`, `bytes` (`Uint8Array`) e `base64()` |

- **`null` é a pessoa que desistiu.** O que dá errado é um `FilePickerError`, e o `code` diz o quê:

  | `code` | |
  | --- | --- |
  | `too-large` | passa de `maxBytes` |
  | `wrong-type` | não é do que `accept` deixa: toda janela tem um jeito de escolher outro arquivo |
  | `unreadable` | o sistema não entregou os bytes |
  | `busy` | já há uma janela aberta |
  | `unavailable` | o sistema não abriu a janela |

  Uma opção errada (`accept` vazio, `maxBytes` zero) é `TypeError` ou `RangeError`, antes de abrir. Em `pickFiles`, um arquivo recusado recusa todos.
- Nenhum erro diz o nome ou o conteúdo de um arquivo, e nada vai para log.
- `type` e a extensão vêm de fora: não provam o que há nos bytes. Quem recebe o arquivo confere.
- A leitura é numa thread do sistema, e os bytes vêm para o programa aos poucos: a tela continua. O arquivo inteiro fica na memória, então dê um `maxBytes`.
  `base64()` é feito de uma vez, na thread do app: uns 0,4 s para 5 MB num Mac.
- Chame de um evento, não do topo de um módulo.

## Por dentro

| | janela | leitura | tipo |
| --- | --- | --- | --- |
| macOS | `NSOpenPanel`, sobre a janela do app | `open`, `read` | `UTType` |
| Windows | `GetOpenFileNameW`, numa thread própria | `CreateFileW`, `ReadFile` | `Content Type` da extensão no registro |
| Android | `ACTION_OPEN_DOCUMENT`, sem nenhuma permissão | `ContentResolver.openFileDescriptor` | `ContentResolver.getType` |
| iOS | `UIDocumentPickerViewController` (o app Arquivos), que entrega uma cópia | a do macOS | `UTType` |

`pick.ts` decide (filtro, limite, desistência, erros) e não conhece sistema: `pick.test.ts` o roda no Bun. `picker.<sistema>.ts` abre a janela. `read-thread.*.ts` e
`window-thread.windows.ts` são o que roda em outra thread: não criam valor nenhum, só leem e escrevem memória do sistema (`read-job.ts`).

No Android a resposta chega por `startForResult`, de `android:app`; um host tirado com `ts-native eject` antes dele precisa das linhas de `onActivityResult` que
estão em `MainActivity.kt`, e o erro diz isso.

## O que não faz

- **iOS:** `accept: "images"` mostra as imagens do app Arquivos, e não a fototeca (`PHPickerViewController`).
- Câmera, recorte, conversão, salvar arquivo, e reabrir depois um arquivo já escolhido.
- **Android:** se o sistema encerrar o app enquanto a janela está aberta, a escolha se perde: a pessoa escolhe de novo.
