---
name: run-example-apps
description: Como abrir qualquer app de examples/* no macOS, no Android, no iOS ou no Windows, e como tirar uma imagem dele.
---

# Rodar os exemplos

Um comando para todos. O que ele faz em cada sistema está em `packages/ts-native-ui-app/src/hosts.ts`, o mesmo código de `ts-native build|run`.

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example
```

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example --shot=.cache/tela.png --size=400x800 --scale=2 -- "click 40 60" "wait 300"
```

```bash
ANDROID_SERIAL=<aparelho> bun run scripts/run-example.ts --example=ts-native-ui-example --platform=android --release
```

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example --platform=windows
```

```bash
bun run scripts/run-example.ts --example=ts-native-ui-example --platform=ios   # o simulador ligado, ou o de IOS_SIMULATOR
```

| Opção | Sem ela |
| --- | --- |
| `--entry=<arquivo>` | `ui.tsx`, depois `main.tsx` |
| `--opt-level=O0\|O1\|O2` | `O2`; `O0` compila mais rápido |
| `--abi=armeabi-v7a` | `arm64-v8a` |
| `--out=<pasta>` | `artifacts/<exemplo>/<sistema>` |
| `--name`, `--id` | `title` e `id` do `ts-native.json` do exemplo; sem ele, o nome da pasta e `dev.nativets.example.<nome>` |
| `--no-launch` | constrói e abre |
| `--live` | não fica olhando os arquivos; com ela, macOS, Android e o simulador do iOS recebem o que for salvo no app aberto (`HOT_RELOAD.md`) |

O nome e o ícone que aparecem no aparelho vêm do `ts-native.json` do exemplo (`title`, `icon`): exemplo que vai para um celular tem o seu.

## O que esperar

- **macOS**: `--shot` desenha com a GPU de verdade, fora da tela e sem foco. Os passos depois do `--` são ações, na ordem.
- **Android**: precisa do JDK 17 (`JAVA_HOME=$(/usr/libexec/java_home -v 17)`). Meça sempre com `--release`. Se o aparelho recusar a instalação, quem autoriza é
  a pessoa, nele.
- **Windows**: a compilação sai do Mac; o comando deixa uma pasta para levar ao PC. Por SSH não há área de trabalho: abra por uma tarefa agendada.
- Imagens do app ficam em `<app>/assets/`, com `src` relativo ao app. Fontes: `@font-face` no CSS, assadas na compilação.

## Quando não precisa do app

Aparência e comportamento se conferem sem janela: `bun run test:ui` e `bun run test:ui-chrome <exemplo>/<tela>`. Abra o app para o que só o sistema mostra:
teclado, gesto, ritmo de quadros, memória.
