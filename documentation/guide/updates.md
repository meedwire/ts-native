# Atualizar o app pela rede

Um app instalado troca de versão sem passar por instalador: baixa só a diferença, abre a nova, e volta sozinho para a anterior se ela não funcionar. Vale para **Windows** e **Android**
distribuídos por você. O iOS não entra (a loja da Apple não deixa trocar código nativo), e um app que vai para a Play Store usa a atualização de lá.

São quatro peças: o **app**, um **lançador** pequeno que abre a versão da vez, o **servidor**, que é seu, e o comando `ts-native update`, de quem publica.

## 1. As chaves

```bash
bunx ts-native update keys minha-chave
```

Faz a chave privada (`minha-chave`) e a pública (`minha-chave.pub`). A privada fica só com quem publica: fora do servidor, fora do repositório, com cópia guardada. Sem ela, nenhum app instalado
aceita uma versão nova; com ela, qualquer um publica.

## 2. O servidor

Um programa seu, compilado ou no Bun, com as rotas de `native-updates/serve`:

```ts
import { UpdateStore } from "@meedwire/native-updates/serve";

const store = new UpdateStore({ folder: "dados", publicKey, token });
```

`folder` guarda as versões e a história dos aparelhos: entra na cópia de segurança. `token` é a senha de quem publica. O servidor não assina nada: invadido, ele não consegue instalar uma versão.

## 3. O app

No `ts-native.json`:

```json
{ "updates": { "url": "https://exemplo.com/updates", "channel": "production" } }
```

E uma vez, na abertura:

```tsx
import { updates } from "@meedwire/ts-native-ui-updates";

updates.start({ url, channel: "production", publicKey, label: "Loja Centro" });

<Show when={updates.state.get().ready}>
  <Pressable onPress={() => updates.reload()}>Atualizar agora</Pressable>
</Show>
```

Ele olha sozinho ao abrir e a cada 30 minutos, baixa e deixa pronta. A versão nova vale na próxima abertura, ou quando o app chama `reload()`; o app nunca reinicia sozinho no meio do uso. Para
conduzir você mesmo: `automatic: false`, com `updates.check()`, `updates.fetch()` e `updates.reload()`.

| `updates.state` | |
| --- | --- |
| `enabled` | há lançador; no `dev` e no Bun é falso, e nada acontece |
| `running`, `available` | a versão em uso e a que há para baixar |
| `checking`, `progress` | olhando; de 0 a 1 enquanto baixa |
| `ready` | baixada e conferida |
| `recalled` | quem publicou cancelou a versão em uso |
| `error` | por que a última tentativa não deu certo |

No Android, um servidor de teste em `http://` só é aceito com `android:usesCleartextTraffic="true"` no `AndroidManifest.xml` do app.

## 4. Publicar

```bash
bunx ts-native build -O2 --platform=android --release
```

```bash
bunx ts-native update publish --platform=android --percent=5 --brake=20:0.1 --send
```

Sem `--send`, só mostra o que faria. `--percent=5` libera para 5 em cada 100 aparelhos; `--brake=20:0.1` pausa sozinho quando, com pelo menos 20 aparelhos, mais de 10% falham. A chave vem de
`TS_NATIVE_UPDATES_KEY` e a senha de `TS_NATIVE_UPDATES_TOKEN`.

## 5. Acompanhar, parar e voltar

| Comando | |
| --- | --- |
| `update status` | por versão: quantos receberam, baixaram, instalaram, confirmaram, falharam, voltaram, e quantos abriram a nova e não falaram mais |
| `update status 1.4.0` | os aparelhos dela, com o motivo de cada falha, e a saúde: quedas, erros, travadas, memória, tempo de abertura |
| `update percent 1.4.0 50` | muda quem recebe; quem já recebeu continua |
| `update pause 1.4.0` · `resume` | para de oferecer, sem mexer em quem já instalou |
| `update cancel 1.4.0 --send` | quem baixou descarta, e quem usa volta para a anterior |

**Confirmada** quer dizer: desenhou o primeiro quadro e ficou de pé. A que cai ao abrir, ou não desenha, volta para a anterior e não é oferecida de novo àquele aparelho. No Windows a volta é na mesma
abertura; no Android a pessoa vê uma abertura falhar, e a seguinte já é a anterior.

## O que cuidar

- **Mudou o que não é TypeScript** (permissão, ícone, classe Java, o `AndroidManifest.xml`): isso só chega por instalador, e a atualização não é oferecida a quem tem o instalador antigo.
- **Mudou o formato do que o app grava:** a versão anterior pode não ler. Publique com `--no-return`: cancelar passa a só impedir novas instalações.
- **O que o servidor sabe de um aparelho** é um número sorteado na instalação, o rótulo que você der, e os passos da atualização. Não ponha pessoa, pedido nem texto digitado no rótulo.
- **Ainda não provado:** o freio e a porcentagem com muitos aparelhos de verdade, e disco cheio.

O contrato inteiro, com o que já rodou num aparelho, está em [`APP_UPDATES.md`](../reference/APP_UPDATES.md).
