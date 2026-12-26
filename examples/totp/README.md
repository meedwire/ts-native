# Authenticator

Códigos de dois fatores (TOTP) na barra de menus do Mac e no Android. Escrito em TypeScript, com JSX e CSS (`ts-native-ui`), e compilado para código nativo pelo
[native-ts-compiler](https://github.com/meedwire/native-ts-compiler): não há navegador nem motor de JavaScript dentro do app.

- Um clique na conta copia o código; na busca, Enter copia o primeiro. O que é copiado vai marcado como confidencial.
- As contas ficam no Chaveiro do Mac, ou cifradas com uma chave do Keystore no Android, e nada é enviado para lugar nenhum.
- SHA-1, SHA-256 e SHA-512, de 6 a 8 dígitos, conta por link `otpauth://` ou digitada.
- "Trazer contas", no menu, copia as contas do app anterior sem mexer nele e confere o que gravou.

## Estrutura

| Caminho | O quê |
| --- | --- |
| `ui.tsx` | O app: liga as telas ao Chaveiro, à área de transferência e ao relógio do Mac |
| `demo.tsx` | O mesmo app com contas inventadas, só na memória. Use este para fotos e medidas |
| `src/totp.ts` | A chave e o código (RFC 6238), feitos pelo `otpauth` do `native-ts-compiler` |
| `src/accounts.ts` | O que é uma conta: link, regras, texto gravado, busca |
| `src/vault.ts` | As contas abertas. Grava antes de mostrar, e não grava se não conseguiu ler |
| `src/clock.ts` | O segundo, que só anda com o app à vista |
| `src/held.ts`, `src/parts.tsx` | O que uma tela guarda enquanto está aberta e as peças dos formulários |
| `src/looking.ts` | A busca e o grupo da lista, que ficam ao trocar de tela |
| `src/previous-app.macos.ts` | Lê as contas do app anterior, no Mac |
| `app/`, `app.css` | As telas, uma por endereço (`/`, `/add`, `/edit/[id]`, `/settings`), e o estilo |
| `tests/` | Os vetores da RFC e o que uma pessoa faz no app, sem janela |

## Uso

Precisa do `native-ts-compiler` clonado ao lado (`../native-ts-compiler`), do Bun e do Xcode.

```bash
bun run test
bun run build    # dist/macos/Authenticator.app
bun run start    # compila e abre
bunx ts-native build --platform android -O2 --release    # dist/android/app/outputs/apk/release/app-release.apk
```

A assinatura (`macos.sign` em `ts-native.json`) é o que o Chaveiro reconhece: sem uma identidade fixa, o Mac volta a perguntar a cada build.
