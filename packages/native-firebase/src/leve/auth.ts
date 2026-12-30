// `firebase/auth` para o ts-native: entrar com e-mail e senha, sair, quem está dentro e o token renovado sozinho (README.md).
import "native:string";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import { decodificarBase64 } from "../nucleo/base64.ts";
import { campo, escreverJson, lerJson, type Json } from "../nucleo/json.ts";
import type { Cancelar } from "../plataforma.ts";
import { nativo } from "../plataformas/nativo.ts";
import { FirebaseError, getApp, type FirebaseApp } from "./app.ts";
import { dentro, itens, montar, type Resposta, objeto, pedir, pedirUmaVez, texto } from "./pedir.ts";

export type Unsubscribe = () => void;
export type NextOrObserver<T> = (valor: T) => void;

/** Renova antes do fim: o token de quem fica com o app aberto o dia todo não pode vencer no meio de uma gravação. */
const FOLGA_MS = 5 * 60_000;
/** Depois de uma renovação que falhou por rede. */
const ESPERA_MS = 30_000;

interface Sessao {
  readonly token: string;
  readonly renovacao: string;
  readonly venceEm: number;
}

/** O que o app oferece para guardar a sessão. O token dela entra na conta da pessoa: use o cofre do sistema (`native-secrets`), e não um arquivo. */
export interface ReactNativeAsyncStorage {
  setItem(key: string, value: string): Promise<void>;
  getItem(key: string): Promise<string | null>;
  removeItem(key: string): Promise<void>;
}

export class Persistence {
  readonly type = "LOCAL";
  /** Uso interno da biblioteca. */
  constructor(readonly guarda: ReactNativeAsyncStorage) {}
}

/** O nome oficial; vale para qualquer guarda com esses três métodos. */
export function getReactNativePersistence(storage: ReactNativeAsyncStorage): Persistence {
  return new Persistence(storage);
}

export interface Dependencies {
  readonly persistence?: Persistence;
}

/** O que o servidor escreveu no token: `sub`, `email` e, em quem entrou com `signInWithCustomToken`, os campos que o seu servidor pôs. */
export type ParsedToken = Record<string, unknown>;

export interface IdTokenResult {
  readonly token: string;
  readonly claims: ParsedToken;
  readonly authTime: string;
  readonly issuedAtTime: string;
  readonly expirationTime: string;
  readonly signInProvider: string | null;
}

/** O meio de um JWT. A assinatura quem confere é o servidor: isto serve para a tela saber quem entrou, não para dar acesso. */
function lerToken(token: string): Json {
  const meio = (token.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/"), binario = decodificarBase64(meio.padEnd(Math.ceil(meio.length / 4) * 4, "="));
  if (binario === null || binario === "") return null;
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binario.charCodeAt(i);
  return lerJson(new TextDecoder().decode(bytes));
}

export class User {
  /** Uso interno da biblioteca. */
  renovando: Promise<string> | null = null;
  constructor(private readonly auth: Auth, readonly uid: string, readonly email: string | null, readonly displayName: string | null, public sessao: Sessao) {}

  get refreshToken(): string { return this.sessao.renovacao; }

  getIdToken(forceRefresh: boolean = false): Promise<string> {
    if (!forceRefresh && this.sessao.venceEm - nativo.relogio.agora() > FOLGA_MS) return Promise.resolve(this.sessao.token);
    // Vários pedidos juntos esperam a mesma renovação
    const emCurso = this.renovando;
    if (emCurso !== null) return emCurso;
    const nova = this.auth.renovar(this);
    this.renovando = nova;
    return nova;
  }

  async getIdTokenResult(forceRefresh: boolean = false): Promise<IdTokenResult> {
    const token = await this.getIdToken(forceRefresh), lido = lerToken(token), provedor = texto(dentro(lido, "firebase", "sign_in_provider"));
    const hora = (nome: string): string => new Date(Number(campo(lido, nome) ?? 0) * 1000).toUTCString();
    const claims: ParsedToken = {};
    if (lido !== null) Object.assign(claims, montar(lido));
    return { token, claims, authTime: hora("auth_time"), issuedAtTime: hora("iat"), expirationTime: hora("exp"), signInProvider: provedor === "" ? null : provedor };
  }
}

export interface UserCredential {
  readonly user: User;
  readonly operationType: "signIn";
}

export class Auth {
  currentUser: User | null = null;
  /** Uso interno da biblioteca. */
  emulador = "";
  readonly ouvintes = new Set<NextOrObserver<User | null>>();
  private cancelarRenovacao: Cancelar = () => {};
  /** Só depois dela se sabe quem está dentro. */
  private pronta: Promise<void> = Promise.resolve();
  private guarda: ReactNativeAsyncStorage | null = null;
  /** A última gravação da sessão: uma depois da outra, para a que vale ser a que fica. */
  private guardando: Promise<void> = Promise.resolve();

  constructor(readonly app: FirebaseApp) {
    app.credencial = { token: (renovar) => this.token(renovar) };
  }

  private async token(renovar: boolean): Promise<string | null> {
    await this.pronta;
    const quem = this.currentUser;
    return quem === null ? null : quem.getIdToken(renovar);
  }

  /** Resolve quando já se sabe se havia alguém dentro. */
  authStateReady(): Promise<void> { return this.pronta; }

  /** Uso de `initializeAuth`. */
  guardarEm(guarda: ReactNativeAsyncStorage): void {
    this.guarda = guarda;
    this.pronta = this.recuperar(guarda);
  }

  private chave(): string { return `firebase:authUser:${this.app.options.apiKey ?? ""}:${this.app.name}`; }

  private async recuperar(guarda: ReactNativeAsyncStorage): Promise<void> {
    let quem: User | null = null;
    try {
      const guardado = await guarda.getItem(this.chave());
      if (guardado !== null) quem = lerUsuario(this, lerJson(guardado));
    } catch {
      // Guarda que não abre ou texto estragado: como se ninguém tivesse entrado
    }
    if (quem === null) return;
    this.currentUser = quem;
    this.agendarRenovacao();
    this.avisarToken();
    void this.conferir(quem);
  }

  /** O app abre já com a pessoa, e o servidor diz ao lado se a conta ainda vale. Sem rede, ela fica. */
  private async conferir(quem: User): Promise<void> {
    try {
      await this.procurar(await quem.getIdToken());
    } catch (motivo) {
      if (motivo instanceof FirebaseError && motivo.code !== "auth/network-request-failed" && this.currentUser === quem) this.trocar(null);
    }
  }

  /** A conta de um token, como o servidor a tem agora. */
  async procurar(token: string): Promise<Json | undefined> {
    const r = await enviar(this.endereco("identitytoolkit.googleapis.com", "accounts:lookup"), "application/json", escreverJson(objeto([["idToken", token]])));
    return itens(campo(r.corpo, "users"))[0];
  }

  private guardar(quem: User | null): void {
    const guarda = this.guarda, antes = this.guardando;
    if (guarda === null) return;
    const gravar = (): Promise<void> => (quem === null ? guarda.removeItem(this.chave()) : guarda.setItem(this.chave(), escreverUsuario(quem)));
    this.guardando = antes.then(gravar, gravar);
    // Quem precisa saber da falha é `signOut`; a entrada vale mesmo sem guardar
    this.guardando.then(() => {}, () => {});
  }

  /** Falha se a sessão que saiu continua guardada. */
  guardado(): Promise<void> { return this.guardando; }

  endereco(servico: string, caminho: string): string {
    const base = this.emulador === "" ? `https://${servico}` : `${this.emulador}/${servico}`;
    return `${base}/v1/${caminho}?key=${encodeURIComponent(this.app.options.apiKey ?? "")}`;
  }

  trocar(quem: User | null): void {
    this.currentUser = quem;
    this.guardar(quem);
    this.agendarRenovacao();
    for (const ouvinte of [...this.ouvintes]) ouvinte(quem);
    this.avisarToken();
  }

  /** Quem usa o token (as escutas do Firestore) refaz a conexão com o novo. */
  private avisarToken(): void {
    for (const avisar of [...this.app.aoTrocarToken]) avisar();
  }

  private agendarRenovacao(): void {
    this.cancelarRenovacao();
    const quem = this.currentUser;
    if (quem === null) return;
    const falta = quem.sessao.venceEm - nativo.relogio.agora() - FOLGA_MS;
    this.cancelarRenovacao = nativo.relogio.agendar(falta > ESPERA_MS ? falta : ESPERA_MS, () => {
      quem.getIdToken().then(() => {}, () => { if (this.currentUser === quem) this.agendarRenovacao(); });
    });
  }

  async renovar(quem: User): Promise<string> {
    try {
      const r = await enviar(this.endereco("securetoken.googleapis.com", "token"), "application/x-www-form-urlencoded", `grant_type=refresh_token&refresh_token=${encodeURIComponent(quem.sessao.renovacao)}`);
      const token = texto(campo(r.corpo, "id_token"));
      quem.sessao = { token, renovacao: texto(campo(r.corpo, "refresh_token")), venceEm: vencimento(campo(r.corpo, "expires_in")) };
      if (this.currentUser === quem) {
        this.guardar(quem);
        this.agendarRenovacao();
        this.avisarToken();
      }
      return token;
    } catch (motivo) {
      // Conta apagada, desativada ou senha trocada: a sessão acabou. Falha de rede não tira ninguém.
      if (motivo instanceof FirebaseError && motivo.code !== "auth/network-request-failed" && this.currentUser === quem) this.trocar(null);
      throw motivo;
    } finally {
      quem.renovando = null;
    }
  }
}

/** Os nomes que o SDK oficial guarda. A senha nunca passa por aqui. */
function escreverUsuario(quem: User): string {
  const { token, renovacao, venceEm } = quem.sessao;
  return escreverJson(objeto([
    ["uid", quem.uid], ["email", quem.email], ["displayName", quem.displayName],
    ["stsTokenManager", objeto([["refreshToken", renovacao], ["accessToken", token], ["expirationTime", venceEm]])],
  ]));
}

function lerUsuario(auth: Auth, guardado: Json): User | null {
  const sessao = campo(guardado, "stsTokenManager"), uid = texto(campo(guardado, "uid")), renovacao = texto(campo(sessao, "refreshToken")), venceEm = campo(sessao, "expirationTime");
  const email = texto(campo(guardado, "email")), nome = texto(campo(guardado, "displayName"));
  if (uid === "" || renovacao === "") return null;
  return new User(auth, uid, email === "" ? null : email, nome === "" ? null : nome, { token: texto(campo(sessao, "accessToken")), renovacao, venceEm: typeof venceEm === "number" ? venceEm : 0 });
}

function vencimento(segundos: Json | undefined): number {
  const duracao = Number(texto(segundos));
  return nativo.relogio.agora() + (Number.isFinite(duracao) && duracao > 0 ? duracao : 3600) * 1000;
}

/** Os códigos do servidor que não viram o nome oficial só trocando `_` por `-` (packages/auth/src/api/errors.ts do SDK oficial). */
const NOMES = new Map<string, string>([
  ["INVALID_LOGIN_CREDENTIALS", "invalid-credential"], ["INVALID_PASSWORD", "wrong-password"], ["EMAIL_NOT_FOUND", "user-not-found"], ["EMAIL_EXISTS", "email-already-in-use"],
  ["INVALID_IDENTIFIER", "invalid-email"], ["TOO_MANY_ATTEMPTS_TRY_LATER", "too-many-requests"], ["PASSWORD_LOGIN_DISABLED", "operation-not-allowed"],
  ["TOKEN_EXPIRED", "user-token-expired"], ["USER_NOT_FOUND", "user-token-expired"], ["INVALID_REFRESH_TOKEN", "user-token-expired"], ["INVALID_ID_TOKEN", "invalid-user-token"],
  ["CREDENTIAL_MISMATCH", "custom-token-mismatch"], ["MISSING_CUSTOM_TOKEN", "internal-error"],
]);

async function enviar(url: string, tipo: string, corpo: string, fazer: typeof pedir = pedir): Promise<Resposta> {
  let r: Resposta;
  try {
    r = await fazer("POST", url, [["Content-Type", tipo]], corpo);
  } catch {
    throw new FirebaseError("auth/network-request-failed", "Firebase: sem resposta do servidor de login (auth/network-request-failed).");
  }
  if (r.status === 200) return r;
  // "TOO_MANY_ATTEMPTS_TRY_LATER : explicação"
  const mensagem = texto(campo(campo(r.corpo, "error"), "message")), nome = mensagem.split(" : ")[0] ?? "";
  if (nome === "") throw new FirebaseError("auth/internal-error", `Firebase: resposta ${r.status} do servidor de login (auth/internal-error).`);
  const codigo = "auth/" + (NOMES.get(nome) ?? nome.toLowerCase().replaceAll("_", "-"));
  throw new FirebaseError(codigo, `Firebase: ${mensagem} (${codigo}).`);
}

const auths = new Map<string, Auth>();

export function getAuth(app: FirebaseApp = getApp()): Auth {
  const existente = auths.get(app.name);
  if (existente !== undefined) return existente;
  const auth = new Auth(app);
  auths.set(app.name, auth);
  return auth;
}

/** Com `deps.persistence`, quem entrou continua dentro quando o app abre de novo. Vem antes do primeiro `getAuth` do app. */
export function initializeAuth(app: FirebaseApp, deps: Dependencies = {}): Auth {
  if (deps.persistence !== undefined && auths.has(app.name)) throw new FirebaseError("auth/already-initialized", "initializeAuth() vem antes do primeiro getAuth() do app.");
  const auth = getAuth(app);
  if (deps.persistence !== undefined) auth.guardarEm(deps.persistence.guarda);
  return auth;
}

export function connectAuthEmulator(auth: Auth, url: string): void {
  auth.emulador = url.endsWith("/") ? url.slice(0, -1) : url;
}

async function entrar(auth: Auth, acao: "signInWithPassword" | "signUp", email: string, senha: string): Promise<UserCredential> {
  await auth.authStateReady();
  const r = await enviar(auth.endereco("identitytoolkit.googleapis.com", `accounts:${acao}`), "application/json", escreverJson(objeto([["returnSecureToken", true], ["email", email], ["password", senha]])), acao === "signUp" ? pedirUmaVez : pedir);
  return entrou(auth, r.corpo, r.corpo);
}

/** `tokens` e `conta` são a mesma resposta ao entrar com senha, e duas ao entrar com token. */
function entrou(auth: Auth, tokens: Json, conta: Json | undefined): UserCredential {
  const nome = texto(campo(conta, "displayName")), endereco = texto(campo(conta, "email"));
  const user = new User(auth, texto(campo(conta, "localId")), endereco === "" ? null : endereco, nome === "" ? null : nome, {
    token: texto(campo(tokens, "idToken")), renovacao: texto(campo(tokens, "refreshToken")), venceEm: vencimento(campo(tokens, "expiresIn")),
  });
  auth.trocar(user);
  return { user, operationType: "signIn" };
}

/** Entra com um token que o seu servidor fez (`createCustomToken`). O que ele pôs no token chega em `user.getIdTokenResult()`. */
export async function signInWithCustomToken(auth: Auth, customToken: string): Promise<UserCredential> {
  await auth.authStateReady();
  const r = await enviar(auth.endereco("identitytoolkit.googleapis.com", "accounts:signInWithCustomToken"), "application/json", escreverJson(objeto([["token", customToken], ["returnSecureToken", true]])));
  // Esta resposta só traz os tokens
  const conta = await auth.procurar(texto(campo(r.corpo, "idToken")));
  if (texto(campo(conta, "localId")) === "") throw new FirebaseError("auth/internal-error", "Firebase: o servidor de login não disse de quem é o token (auth/internal-error).");
  return entrou(auth, r.corpo, conta);
}

export function signInWithEmailAndPassword(auth: Auth, email: string, password: string): Promise<UserCredential> {
  return entrar(auth, "signInWithPassword", email, password);
}

export function createUserWithEmailAndPassword(auth: Auth, email: string, password: string): Promise<UserCredential> {
  return entrar(auth, "signUp", email, password);
}

export async function signOut(auth: Auth): Promise<void> {
  await auth.authStateReady();
  if (auth.currentUser !== null) auth.trocar(null);
  await auth.guardado();
}

/** Chama com quem está dentro agora, e a cada entrada ou saída. */
export function onAuthStateChanged(auth: Auth, nextOrObserver: NextOrObserver<User | null>): Unsubscribe {
  auth.ouvintes.add(nextOrObserver);
  void auth.authStateReady().then(() => { if (auth.ouvintes.has(nextOrObserver)) nextOrObserver(auth.currentUser); });
  return () => { auth.ouvintes.delete(nextOrObserver); };
}

export function getIdToken(user: User, forceRefresh: boolean = false): Promise<string> { return user.getIdToken(forceRefresh); }
export function getIdTokenResult(user: User, forceRefresh: boolean = false): Promise<IdTokenResult> { return user.getIdTokenResult(forceRefresh); }
