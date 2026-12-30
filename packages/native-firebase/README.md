# native-firebase

Login, Cloud Firestore e Realtime Database do Firebase em programas do ts-native, com os nomes e as assinaturas da API modular oficial. É TypeScript sobre o `fetch` e o
`WebSocket` do ts-native: não usa o SDK oficial nem os SDKs de Android e iOS.

**Não é um produto do Google, nem é endossado por ele.** Firebase é marca do Google LLC. Licença Apache 2.0; a origem do que foi escrito a partir do SDK oficial está em `NOTICE`.

**Ainda não foi testado contra o servidor real do Google**, só contra os emuladores dele e servidores de mentira ([o que falta provar](#o-que-não-foi-testado)).

```ts
import { console } from "native:console";
import { initializeApp } from "@meedwire/native-firebase/app";
import { getAuth, signInWithEmailAndPassword } from "@meedwire/native-firebase/auth";
import { getDatabase, onValue, ref, set } from "@meedwire/native-firebase/database";
import { collection, getFirestore, limit, onSnapshot, orderBy, query } from "@meedwire/native-firebase/firestore";

const app = initializeApp({ apiKey, projectId, databaseURL });
await signInWithEmailAndPassword(getAuth(app), email, password);

const stop = onSnapshot(query(collection(getFirestore(app), "orders"), orderBy("at", "desc"), limit(50)), (orders) => {
  for (const change of orders.docChanges()) console.log(change.type, change.doc.id);
});
onValue(ref(getDatabase(app), "tables/m1"), (table) => { if (table.exists()) console.log(table.child("open").val()); });
await set(ref(getDatabase(app), "tables/m1/open"), true);
```

## O que tem

**O que não está na tabela não existe:** o import falha na compilação. Nada finge que funciona.

| Módulo | O que tem |
| --- | --- |
| `/app` | `initializeApp`, `getApp`, `getApps`, `FirebaseError` |
| `/auth` | `getAuth`, `initializeAuth` (com `persistence`), `getReactNativePersistence`, `connectAuthEmulator`, `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signInWithCustomToken`, `signOut`, `onAuthStateChanged`, `auth.authStateReady()`, `getIdToken` (renovado sozinho 5 minutos antes de vencer), `getIdTokenResult` (com `claims`) |
| `/firestore`, ler | `getFirestore`, `connectFirestoreEmulator`, `doc`, `collection`, `query`, `where`, `orderBy`, `limit`, `getDoc`, `getDocs`, `onSnapshot`, `docChanges()` |
| `/firestore`, gravar | `setDoc` (com `merge`), `updateDoc` (com `"a.b"`), `addDoc`, `deleteDoc`, `doc(coleção)` com id sorteado, `writeBatch`, `runTransaction` (com `maxAttempts`), `Timestamp`, `GeoPoint`, `serverTimestamp`, `increment`, `arrayUnion`, `arrayRemove`, `deleteField` |
| `/database`, ler | `getDatabase` (com `databaseURL` ou o endereço), `connectDatabaseEmulator`, `ref`, `child`, `get`, `onValue`, `onChildAdded`, `onChildChanged`, `onChildMoved`, `onChildRemoved` (com `onlyOnce`), `.info/connected`, `.info/serverTimeOffset`, `query`, `orderByChild`, `orderByKey`, `orderByValue`, `limitToFirst`, `limitToLast`, `startAt`, `startAfter`, `endAt`, `endBefore`, `equalTo` |
| `/database`, gravar | `set`, `update` (com `"a/b"`), `push`, `remove`, `runTransaction`, `serverTimestamp`, `increment`, `onDisconnect`, `goOffline`, `goOnline` |

## Diferenças para o SDK oficial

**Login**

- Sem `persistence`, a sessão fica só na memória. `getReactNativePersistence(guarda)` aceita qualquer objeto com `getItem`, `setItem` e `removeItem` que devolvam `Promise`.
  Guarde no cofre do sistema (`native-secrets`): o token entra na conta da pessoa. A senha não é guardada.
- Ao reabrir, o app já sabe quem está dentro sem esperar a rede, e o servidor confirma ao lado; o oficial espera a resposta. Conta recusada sai, e o guardado some.
- Se guardar falha, a entrada vale mesmo assim; se apagar falha, `signOut` rejeita.

**Firestore**

- **Não há cache.** A tela muda quando a escuta traz a mudança, não na hora de gravar. Sem conexão, ler e gravar falham com `unavailable`, e nada fica na fila.
- `data()` devolve `Record<string, unknown>`, e não `any`: o app confere o tipo de cada campo.
- `docChanges()` tem `type` e `doc`, sem os índices. As fotos não têm `metadata`.
- `runTransaction` tenta de novo só quando outro gravou no meio; sem conexão devolve `unavailable`, e o oficial ainda insiste.

**Realtime Database**

- A gravação aparece na escuta quando o servidor a confirma, não antes: o oficial mostra na hora e desfaz se for recusada. Pela mesma razão, o que foi pedido em `onDisconnect`
  só aparece neste aparelho quando a conexão volta.
- Sem conexão, `set`, `update`, `remove` e `get` **esperam a volta**, como no oficial; só na memória, então fechar o app perde o que esperava.
- Se a conexão cai depois do envio e antes da resposta, a gravação vai de novo. Com `increment` ela falha com `DISCONNECT`, porque repetir somaria duas vezes; o oficial repete.
  `runTransaction` também falha com `DISCONNECT`, como no oficial.
- `runTransaction` lê o valor do servidor antes de chamar a função, em vez de começar com `null`. `applyLocally` não existe.
- `val()` devolve `unknown`. Argumento errado é um `FirebaseError` com `database/invalid-argument`, e não o texto do oficial.
- Não há `off()` (use a função que `onValue` devolve), `setPriority`, `orderByPriority`, `refFromURL`, `enableLogging` nem a conexão por HTTP de quem não tem WebSocket.

## Quando a conexão cai

- **Pedidos** (login, e ler e gravar no Firestore): sem resposta porque a conexão se perdeu, repetem-se até duas vezes (50 e 400 ms), sem duplicar documento novo. Criar conta não
  se repete. Uma gravação com `increment` só se repete se o mesmo `commit` cria um documento que não existia, porque aí a repetição é recusada inteira; nos outros casos falha com
  `unavailable`, sem dizer se valeu.
- **Escutas do Firestore:** um canal só por banco. Ele volta sozinho (1 s, depois 1,5 vez mais, até 1 minuto) e continua de onde parou: o servidor manda, e cobra, só a diferença.
- **Realtime Database:** um WebSocket por banco. Uma escuta sem filtro serve às que estão dentro dela. Na volta, cada escuta manda o resumo do que já tem: se confere, o servidor não
  manda nada; se não, manda a pasta inteira, e o app recebe só o que mudou. Conexão que morre calada é percebida em 1 minuto.
- Token novo ou outra pessoa: as escutas passam a usá-lo sem o app fazer nada.

## As peças, e quem depende de quem

| Arquivo | O que faz | Depende de |
| --- | --- | --- |
| `src/leve/app.ts` | os apps, e quem dá o token aos outros | nada |
| `src/leve/auth.ts` | a sessão: entrar, renovar, guardar, sair | `app.ts`, `pedir.ts` |
| `src/leve/firestore.ts`, `escuta.ts`, `valores.ts` | a API do Firestore; as escutas de um banco; os valores do protocolo | `pedir.ts`, `nucleo/webchannel.ts` |
| `src/leve/database.ts`, `canal.ts`, `arvore.ts` | a API do Realtime Database; o WebSocket e a fila; os dados, a ordem e o resumo | `pedir.ts` |
| `src/leve/pedir.ts` | um pedido HTTP com JSON, com prazo e repetição | `nucleo/json.ts`, `plataformas/nativo.ts` |
| `src/nucleo/` | JSON de chaves abertas, base64 e o canal HTTP do Firestore | `plataforma.ts` |
| `src/plataformas/nativo.ts` | `fetch`, `WebSocket`, relógio e sorteio: o único que fala com o sistema | nada |

O código é uma cópia da camada leve do `fire-ts`, onde ficam as provas contra o SDK oficial. **Mude lá**, rode as provas e copie com `bun ferramentas/pacote.ts`.

## Quanto pesa

Programa de terminal, macOS arm64, `-O2`, em 2026-12-29:

| Programa | Binário |
| --- | --- |
| sem nada do Firebase | 84.968 bytes |
| só `fetch` e `WebSocket` do ts-native | 1.176.680 bytes |
| só `native-firebase/app` e `/database` (que já trazem os dois de cima) | 3.277.576 bytes |

Quem não importa paga zero: com ou sem o pacote ao lado, o binário do programa sem Firebase é o mesmo, fora o identificador de 16 bytes que o ligador do macOS tira do conteúdo e do nome.

## Provas

- `bun test packages/native-firebase`: a árvore, os valores, os pedidos, o canal, e as quedas do Realtime Database contra um servidor de mentira. Sem emulador.
- `fixtures/checks/native-firebase/firebase_local.ts`: um programa compilado que passa por app, login e database contra servidores que ele mesmo abre.
- No `fire-ts`, contra os emuladores do Google e o SDK oficial 12.19.0, em 2026-12-29: o roteiro do Realtime Database dá as mesmas 137 linhas, também compilado a partir deste pacote no
  macOS, num Android e num Linux; o do login e do Firestore, as mesmas 61, no Bun e compilado no macOS a partir da origem deste código.

- Num app do ts-native-ui com os pacotes do npm, em 2026-12-29: login, gravar e ler com acento, lote, consulta, três transações ao mesmo tempo, recusa por regra e escuta ao vivo, no macOS, no
  Windows e num emulador com Android 16.

### O que não foi testado

- **O servidor real do Google**, em nenhum dos três serviços: nem o TLS dele, nem limites de uso, nem um banco grande.
- **iOS:** a fixture gera código para ele, mas nada foi rodado lá.
- **Realtime Database dentro de um app do Android ou do Windows:** as 137 linhas e a fixture rodaram num Redmi com Android 16, na máquina Java do sistema, sem app; no Windows, nada dele rodou.
- **Troca de rede num celular**, em qualquer dos dois.
- **Firestore no Linux:** só rodou o Realtime Database (arm64, musl).
- Compilado, as quedas de conexão: elas foram provadas no Bun.
