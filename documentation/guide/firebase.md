# Firebase: login, Firestore e Realtime Database

`native-firebase` tem os nomes e as assinaturas da API modular do Firebase, escritos em TypeScript para o ts-native. **Não é um produto do Google**, e ainda não foi testado contra o
servidor real dele: só contra os emuladores. Antes de pôr um app na rua, prove o seu com um projeto de teste.

```ts
import { console } from "native:console";
import { initializeApp } from "@meedwire/native-firebase/app";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword } from "@meedwire/native-firebase/auth";
import { getDatabase, onChildAdded, push, ref, runTransaction, serverTimestamp, set } from "@meedwire/native-firebase/database";

const app = initializeApp({ apiKey: "…", projectId: "minha-loja", databaseURL: "https://minha-loja-default-rtdb.firebaseio.com" });
const auth = getAuth(app), database = getDatabase(app);

onAuthStateChanged(auth, (user) => console.log(user?.uid ?? "ninguém"));
await signInWithEmailAndPassword(auth, "ana@exemplo.com", password);

const orders = ref(database, "orders");
const stop = onChildAdded(orders, (order) => console.log(order.key, order.child("total").val()));   // val(): unknown, o app confere
await set(push(orders), { total: 30, at: serverTimestamp() });
await runTransaction(ref(database, "count"), (now) => (typeof now === "number" ? now : 0) + 1);
stop();
```

Num app que já usa `firebase`, mudam os imports: `firebase/database` vira `native-firebase/database`, e assim com `app`, `auth` e `firestore`.

## Entrar com o token do seu servidor

`signInWithCustomToken(auth, token)` entra com o que o `createCustomToken` do seu servidor assinou. O que ele pôs no token chega em `(await user.getIdTokenResult()).claims`.

## Continuar dentro ao reabrir

Sem `persistence`, fechar o app é sair. Com ela, a sessão fica onde você disser; use o cofre do sistema, porque o token entra na conta da pessoa:

```ts
import { getReactNativePersistence, initializeAuth } from "@meedwire/native-firebase/auth";

// `vault`: getItem, setItem e removeItem que devolvem Promise, sobre o `native-secrets`
const auth = initializeAuth(app, { persistence: getReactNativePersistence(vault) });
await auth.authStateReady();
```

## Nos emuladores

`connectAuthEmulator(auth, "http://127.0.0.1:9099")`, `connectFirestoreEmulator(firestore, "127.0.0.1", 8080)` e `connectDatabaseEmulator(database, "127.0.0.1", 9000)`, antes do primeiro uso.
Um projeto com nome `demo-…` nunca fala com a nuvem.

**Num app do Android**, os emuladores falam `http://`, que o sistema recusa: o login falha com `auth/network-request-failed`. Para testar com eles, `bunx ts-native eject --platform android`
e `android:usesCleartextTraffic="true"` no `<application>` do `AndroidManifest.xml`. Tire antes de publicar: o servidor real é `https://`. Com um aparelho no cabo,
`adb reverse tcp:9099 tcp:9099` faz `127.0.0.1` chegar ao seu computador.

## Suportado, diferente, fora

**Suportado:** entrar com e-mail e senha ou com token do servidor; no Firestore, ler, escutar, consultar, gravar, lote e transação; no Realtime Database, o mesmo, mais `onDisconnect` e
`.info`. A lista inteira está no `README.md` do pacote; o que não está nela não compila.

**Diferente do oficial:**

| Lá | Aqui |
| --- | --- |
| a tela muda na hora de gravar, e desfaz se o servidor recusar | muda quando o servidor confirma |
| Firestore com cache, e fila sem conexão | sem cache: sem conexão, ler e gravar falham com `unavailable` |
| Realtime Database sem conexão: espera a volta | igual, só na memória |
| `increment` do Realtime Database repetido se a resposta se perde | falha com `DISCONNECT`, para não somar duas vezes |
| `data()` e `val()` são `any` | `Record<string, unknown>` e `unknown` |
| `off()` | a função que `onValue` e as outras devolvem |

**Fora:** entrar com Google, Apple, telefone ou anônimo; Storage, Functions, Messaging, Analytics; cache em disco; no Firestore, `startAfter` e contagens; no Realtime Database,
prioridades.

**Não testado:** o servidor real do Google, iOS, e o Realtime Database dentro de um app no Android e no Windows (neles o login e o Firestore rodaram, contra os emuladores). O que foi
provado, e como, está no `README.md` do pacote.
