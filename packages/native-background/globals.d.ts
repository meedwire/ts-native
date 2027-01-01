// For the editor: the names of the web that this package gives. In an app: `"types": ["app", "@meedwire/native-background/globals"]` in the tsconfig.json. The
// compiler gives the modules themselves, and has no more than what is here. It can go together with the "DOM" and "WebWorker" libraries,
// whose `BroadcastChannel` then wins: that one does not say what it carries, and takes no `<State>`.

interface ImportMeta { readonly url: string }

interface ExtendableEvent extends Event { waitUntil(ends: Promise<unknown>): void }
interface PeriodicSyncEvent extends ExtendableEvent { readonly tag: string }
interface SyncEvent extends ExtendableEvent { readonly tag: string; readonly lastChance: boolean }

interface SyncManager {
  register(tag: string): Promise<void>;
  getTags(): Promise<string[]>;
}
interface PeriodicSyncManager {
  register(tag: string, options?: { minInterval?: number }): Promise<void>;
  getTags(): Promise<string[]>;
  unregister(tag: string): Promise<void>;
}
interface ServiceWorkerRegistration {
  readonly sync: SyncManager;
  readonly periodicSync: PeriodicSyncManager;
  unregister(): Promise<boolean>;
}
interface ServiceWorkerContainer {
  readonly ready: Promise<ServiceWorkerRegistration>;
  register(script: URL, options?: { type?: "classic" | "module" }): Promise<ServiceWorkerRegistration>;
  getRegistration(): Promise<ServiceWorkerRegistration | undefined>;
}

interface Clients { claim(): Promise<void> }
interface ServiceWorkerGlobalScope {
  readonly registration: ServiceWorkerRegistration;
  readonly clients: Clients;
  skipWaiting(): Promise<void>;
  addEventListener(type: "activate" | "install", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "periodicsync", listener: (event: PeriodicSyncEvent) => void): void;
  addEventListener(type: "sync", listener: (event: SyncEvent) => void): void;
  removeEventListener(type: "activate" | "install", listener: (event: ExtendableEvent) => void): void;
  removeEventListener(type: "periodicsync", listener: (event: PeriodicSyncEvent) => void): void;
  removeEventListener(type: "sync", listener: (event: SyncEvent) => void): void;
}

type LockMode = "exclusive" | "shared";
interface Lock { readonly name: string; readonly mode: LockMode }
interface LockOptions { mode?: LockMode; ifAvailable?: boolean; signal?: AbortSignal }
interface LockManager {
  request<T>(name: string, callback: (lock: Lock) => T | Promise<T>): Promise<T>;
  request<T>(name: string, options: LockOptions, callback: (lock: Lock | null) => T | Promise<T>): Promise<T>;
}

interface BroadcastChannelEvents<Message> { message: MessageEvent<Message>; messageerror: MessageEvent<null> }
interface BroadcastChannel<Message = unknown> extends EventTarget {
  readonly name: string;
  onmessage: ((this: BroadcastChannel<Message>, event: MessageEvent<Message>) => unknown) | null;
  onmessageerror: ((this: BroadcastChannel<Message>, event: MessageEvent<null>) => unknown) | null;
  postMessage(message: Message): void;
  close(): void;
  addEventListener<Type extends keyof BroadcastChannelEvents<Message>>(type: Type, listener: (this: BroadcastChannel<Message>, event: BroadcastChannelEvents<Message>[Type]) => unknown, options?: AddEventListenerOptions | boolean): void;
  removeEventListener<Type extends keyof BroadcastChannelEvents<Message>>(type: Type, listener: (this: BroadcastChannel<Message>, event: BroadcastChannelEvents<Message>[Type]) => unknown, options?: EventListenerOptions | boolean): void;
}
declare var BroadcastChannel: { new <Message = unknown>(name: string): BroadcastChannel<Message> };

interface Navigator { readonly locks: LockManager; readonly serviceWorker: ServiceWorkerContainer }
declare var navigator: Navigator;
declare var self: ServiceWorkerGlobalScope;
