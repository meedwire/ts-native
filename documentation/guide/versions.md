# Versões

O que mudou em cada versão, da mais nova para a mais antiga. O código de cada uma é a tag de mesmo número no repositório (`v0.0.3-beta`), e os pacotes do npm são feitos dela.

É uma beta: **qualquer versão pode mudar a API.** O projeto criado pelo `init` fica na versão em que nasceu. Para criar um com uma versão certa, diga o número:

```bash
bunx @meedwire/ts-native@0.0.3-beta init meu-app --template app
```

## 0.0.3-beta · 2026-12-28

- **iOS:** os apps abrem no simulador, desenhados por Metal (`ts-native run --platform=ios`). Ainda não foi testado num aparelho.
- **Linux:** programas sem tela, com sinais, `fetch`, `WebSocket` e `EventSource`.
- **Windows:** rede (`native:net`, `http`, `https`, `tls`, `http2`, `dns`), também em app com janela.
- **Fotos da internet** na tela, nos quatro sistemas, lidas fora da thread da interface. `native-image` lê, corta e grava PNG e JPEG.
- **Tela:** eventos de ponteiro, `<textarea>`, barra de rolagem que se arrasta, escolha de arquivo do sistema.
- **App:** primeiro e segundo plano, links próprios, pasta de dados e armazenamento.
- **Rede:** TLS 1.2 no cliente e no servidor, certificado de cliente, `protocols` e `headers` no WebSocket. Um pedido HTTP custa 206 mil instruções, e não 455 mil.
- **Linguagem:** `normalize`, `localeCompare` e maiúsculas do Unicode inteiro, `\p{…}` e índices no RegExp, mais funções de `Math`, `scrypt`.
- **Velocidade:** texto somado em laço, RegExp global, `replaceAll`, `join`, URL e `Object.keys` não ficam mais lentos ao quadrado com o tamanho.
- **Edição ao vivo** no Mac troca o código direto na memória.

## 0.0.2-beta · 2026-12-26

- **Linguagem:** campos `#privados`, `static { }`, `get` e `set` em literal, `await` no topo do módulo, iterador próprio, funções geradoras e assíncronas, `for await`, `using`, `fn.name`.
- **Texto nítido em qualquer tamanho:** o app leva o contorno das letras, e não imagens delas. O pacote perdeu 1,1 MB.

## 0.0.1-beta · 2026-12-26

A primeira: o compilador, a biblioteca do Node, e a UI em TSX e CSS no macOS, no Android e no Windows.
