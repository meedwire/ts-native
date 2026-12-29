# Exemplos

Cada exemplo ensina uma coisa e é compilado de verdade. Um caso de teste não é exemplo: vai para `fixtures/`.

| Exemplo | O que mostra |
| --- | --- |
| `ts-native-ui-example` | a UI inteira: uma página por recurso, com navegação por arquivos (`app/`) |
| `totp` | um app inteiro: códigos de dois fatores na barra de menus do Mac e no Android, com as contas no cofre do sistema |
| `threads` | conta pesada em várias threads com a tela livre (`native:threads`) |
| `native-view` | um componente do sistema (mapa, calendário) dentro da tela em TSX |
| `battery` | falar com o sistema só com TypeScript: a bateria pelo IOKit no macOS, por `UIDevice` no iOS e por `Intent` no Android |
| `react` | uma tela de React Native com os mesmos imports (`react`, `react-native`): lista, busca, formulário e mudança otimista |
| `system` | área de transferência, links e encerrar, com o mesmo código em todos os sistemas |

```bash
bun run scripts/run-example.ts --example=threads                      # macOS
bun run scripts/run-example.ts --example=threads --platform=android   # aparelho ou emulador ligado
bun run scripts/run-example.ts --example=threads --platform=ios       # simulador
```

O exemplo é a prova do motor: se algo sai errado nele, o que se corrige é o motor, nunca o exemplo.
