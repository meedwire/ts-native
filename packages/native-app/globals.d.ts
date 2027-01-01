// For the editor: the names of the web that this package gives. In an app: `"types": ["app", "@meedwire/native-app/globals"]` in the tsconfig.json. The compiler
// gives the modules themselves, and has no more than what is here.

interface Storage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}
declare var localStorage: Storage;
declare var sessionStorage: Storage;
