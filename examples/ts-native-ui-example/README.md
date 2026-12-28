# TS Native UI Example

Exemplo canônico compartilhado de `ts-native-ui-engine`.

`ui.tsx` importa o CSS e as páginas são os arquivos de `app/` (uma por rota). A janela de cada sistema é do motor, não do exemplo.

```bash
bun run android
bun run macos
bun run scripts/run-example.ts --example=ts-native-ui-example --platform=windows
```

Sem janela, contra o Chrome (`screens.json` diz as telas e os passos):

```bash
bun run test:ui-chrome ts-native-ui-example
```

Com hot reload ([HOT_RELOAD.md](../../documentation/reference/HOT_RELOAD.md)), que troca `.tsx` e `.css` desta pasta no aplicativo aberto, também durante uma conta da página Threads Lab:

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example --live
```

A conta em si mora em `examples/threads/primes.ts`, fora desta pasta: mudar esse arquivo pede abrir de novo.

## Laboratórios

Uma página para cada assunto, no fim do menu. Todas passam por ações ao acaso em `tests/`: depois de qualquer uma, a tela tem de ser a que o mesmo estado
dá ao abrir.

| Página | O que mostra |
|---|---|
| Filter Lab | `filter` com transição, e `backdrop-filter: blur()` como vidro sobre uma lista que rola |
| Threads Lab | conta pesada em 1 a 8 threads (`parallel` de `native:threads`), com a tela solta e cancelamento |
| Async Lab | `async`/`await` nos eventos: um por vez, `Promise.all`, falha com `catch` e o que já está pronto |
| OTP Lab | o pacote `otpauth` do npm, com o segredo público de teste da RFC 6238 |
| Native Lab | o calendário do sistema (`nativeView`) dentro da página, com um aviso por cima. Android, iOS, macOS e Windows |
| Touch, Drawer, List, Form e State Lab | toque, gaveta, lista, formulário e estado |

## Scroll Lab

Abra **Scroll Lab** no fim do menu. As cinco abas usam FlatList com janela de 50vh. A estimativa por item é de 48 px nas quatro primeiras e de 96 px em Rich. Os itens têm chaves determinísticas e o cabeçalho registra o item selecionado.

| Aba | Rota | Variação em relação à primeira |
|---|---|---|
| 100 | /scroll-lab | 100 linhas de 48 px |
| 1,000 | /scroll-lab-volume | 1.000 linhas |
| Deep | /scroll-lab-deep | Quatro Views adicionais por linha |
| Mixed | /scroll-lab-mixed | Alturas alternadas de 32 e 64 px |
| Rich | /scroll-lab-rich | 100 cartões de 96 px com iniciais, cliente, projeto, etiqueta de status e barra percentual. Toque em qualquer parte para selecionar. |
