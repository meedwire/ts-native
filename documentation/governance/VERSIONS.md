# Versões e tags

O que mudou para quem usa está em [versions.md](../guide/versions.md). Aqui, a regra.

## O número

- Os pacotes têm **um número só**, também os que não mudaram: o `ts-native` pede cada um na versão dele.
- Enquanto é beta, `0.0.N-beta`: cada publicação soma um em `N`, e qualquer uma pode mudar a API. O que quebra um programa vai em `### Quebra`, na página da versão.
- A partir da 1.0.0 vale o [SemVer](https://semver.org/lang/pt-BR/): o que quebra soma no primeiro número, recurso novo no segundo, correção no terceiro.
- Um número publicado não se reusa. Saiu errado, sai outro.

## A tag

- `v<versão>`, anotada, no commit do `main` do repositório público que virou os pacotes do npm. A mensagem dela é o texto da versão em `versions.md`, e a autoria é a do commit.
- **Uma tag publicada não muda de lugar nem se apaga.** Quem fixou a versão conta com isso.
- Vem depois do npm: ela diz o que saiu, e não o que ia sair.

A lista é a do git: `git tag`.

## Publicar uma versão

1. O número novo no `package.json` dos pacotes, no README público, e a parte da versão em `versions.md`. Sem as duas últimas a cópia pública não é feita.
2. `bun run support-map`, para a página do que é suportado dizer o que acontece nesta versão, e os checks completos.
3. A cópia pública, o commit com o número da versão, e o envio para o `main`.
4. Os pacotes no npm, direto em `latest`. Com um token de publicação que dispensa o segundo fator em `~/.npmrc-publicar`, o `publish.ts` o usa e não pede nada; o arquivo fica de uma versão para a outra. Sem ele são duas confirmações: o login e a do primeiro pacote, em que se marca a caixa que dispensa o segundo fator por 5 minutos. O `publish.ts` empacota tudo antes para os outros
   caberem nesse tempo. Não mova etiquetas com `npm dist-tag`: ele pede uma confirmação por pacote.
5. Instalar do npm numa pasta vazia, criar um app e abrir. O registro pode levar alguns minutos para mostrar um pacote novo. O número aparece antes do arquivo: espere o `.tgz` de todos responder 200.
6. A tag. O comando baixa cada pacote do npm, compara com o commit byte a byte, e recusa se algo for diferente, se faltar o texto da versão ou se a tag já estiver em outro commit.

Os comandos dos passos 3, 4 e 6 são `public-copy.ts`, `publish.ts` e `tag.ts`, de `scripts/release/`, que não vai na cópia pública. Enviar, publicar e pôr a tag são
sempre uma decisão de quem mantém, uma por versão.
