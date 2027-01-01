# Guia do ts-native

Para quem vai usar. O que o repositório cobra de quem o mantém está em `../governance/`; o contrato de cada parte, em `../reference/`.

1. [Como funciona](how-it-works.md): do TypeScript ao binário, por que só entra o que você importa, e como a tela é desenhada.
2. [Como usar](using.md): instalar, criar um programa e um app, chamar o sistema, usar threads, testar.
3. [Trazer um app React ou React Native](react.md): trocar a dependência e manter o código, e o que é diferente.
4. [Falar com o sistema e componentes nativos](native.md): usar as classes do sistema só com TypeScript, receber eventos e pôr uma vista nativa na página.
5. [Estado fora da tela](state.md): as bibliotecas `native-store` e `ts-native-ui-store`, com a API do zustand, o que ela tem de diferente e quanto custa.
6. [O que é suportado](support.md): JavaScript, módulos do Node, CSS e HTML, peça por peça, com o que ainda falta.
7. [Os desafios](challenges.md): o que foi difícil, o que deu errado e o que ainda falta.
8. [axios](axios.md): migrar um app que usa axios: o que é igual, o que muda e o que fica de fora.
9. [Dados do servidor](query.md): a API do TanStack Query, o que é igual, o que difere e o que ficou fora.
10. [Atualizar o app pela rede](updates.md): publicar uma versão, acompanhar cada aparelho, parar e voltar.
11. [Tarefas em segundo plano](background.md): rodar uma classe com o app fechado, repetir de tempos em tempos e manter um serviço ligado.
12. [Versões](versions.md): o que mudou em cada uma.
