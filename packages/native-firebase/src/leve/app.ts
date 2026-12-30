// `firebase/app` para o ts-native: os nomes e assinaturas oficiais do que a camada leve cobre (README.md).
import { Map } from "native:map";
import { Set } from "native:set";

export interface FirebaseOptions {
  apiKey?: string;
  appId?: string;
  authDomain?: string;
  databaseURL?: string;
  messagingSenderId?: string;
  projectId?: string;
  storageBucket?: string;
}

export class FirebaseError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "FirebaseError";
  }
}

/** Quem dá o token aos outros serviços. O Auth se registra no aplicativo; sem ele, os pedidos vão sem `Authorization`. */
export interface Credencial {
  /** `null` sem ninguém dentro. `renovar` não aceita o token guardado. */
  token(renovar: boolean): Promise<string | null>;
}

export class FirebaseApp {
  /** Uso interno da biblioteca. */
  credencial: Credencial | null = null;
  /** Uso interno: chamados quando a pessoa ou o token muda. */
  readonly aoTrocarToken = new Set<() => void>();
  constructor(readonly name: string, readonly options: FirebaseOptions) {}
}

const PADRAO = "[DEFAULT]";
const apps = new Map<string, FirebaseApp>();

export function initializeApp(options: FirebaseOptions, name: string = PADRAO): FirebaseApp {
  const existente = apps.get(name);
  if (existente !== undefined) {
    if (existente.options.projectId === options.projectId && existente.options.apiKey === options.apiKey) return existente;
    throw new FirebaseError("app/duplicate-app", `Firebase: já existe um app "${name}" com outras opções (app/duplicate-app).`);
  }
  const app = new FirebaseApp(name, options);
  apps.set(name, app);
  return app;
}

export function getApp(name: string = PADRAO): FirebaseApp {
  const app = apps.get(name);
  if (app === undefined) throw new FirebaseError("app/no-app", `Firebase: chame initializeApp() antes de usar o app "${name}" (app/no-app).`);
  return app;
}

export function getApps(): FirebaseApp[] {
  return [...apps.values()];
}
