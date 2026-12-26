// The accounts the app has open, and what it asks of the computer. Nothing here knows a screen.
import { signal } from "@meedwire/ts-native-ui";
import { problemOf, readAccounts, readOldAccounts, writtenAccounts, type Account, type Draft } from "./accounts.ts";
import { keyOf, plainSecret } from "./totp.ts";

export interface Computer {
  read: () => string | undefined;
  write: (text: string) => void;
  copy: (text: string) => void;
  // What the app before this one kept, when it is still there. Only where there was one.
  before: (() => string | undefined) | undefined;
  now: () => number;
  quit: () => void;
}

const kept = signal<Account[]>([]);
// Why the accounts could not be read. While it is there nothing is written: it would go over what the person has.
const closed = signal("");
let computer: Computer | undefined;
// Read when the first screen asks: on Android the system only comes with the window, after the modules start.
let read = false;

export function accounts(): Account[] { return kept.get(); }
export function whyClosed(): string {
  if (!read) openVault(here());
  return closed.get();
}
export function useComputer(on: Computer): void {
  computer = on;
  read = false;
}
export function here(): Computer {
  if (computer === undefined) throw new Error("no computer yet");
  return computer;
}
export function openVault(on: Computer): void {
  computer = on;
  read = true;
  try {
    const text = on.read();
    kept.set(text === undefined ? [] : readAccounts(text));
    closed.set("");
  } catch (error) { closed.set(said(error)); }
}

function said(error: unknown): string { return error instanceof Error ? error.message : "motivo desconhecido"; }
// Writes first, and only shows what is written. Returns what went wrong.
function keep(next: Account[]): string {
  if (closed.get() !== "") return "As contas não estão abertas";
  try { here().write(writtenAccounts(next)); } catch (error) { return "Não foi possível salvar: " + said(error); }
  kept.set(next);
  return "";
}
export function addAccount(draft: Draft): string {
  const problem = problemOf(draft);
  if (problem !== "") return problem;
  const secret = plainSecret(draft.secret), key = keyOf(secret)?.base32;
  if (kept.get().some((account) => keyOf(account.secret)?.base32 === key)) return "Já existe uma conta com esta chave";
  return keep([...kept.get(), {
    id: "account-" + here().now() + "-" + kept.get().length, issuer: draft.issuer.trim(), name: draft.name.trim(), group: draft.group.trim(), secret,
    digits: draft.digits, period: draft.period, algorithm: draft.algorithm,
  }]);
}
export function renameAccount(id: string, issuer: string, name: string, group: string): string {
  if (issuer.trim() === "") return "Informe o serviço";
  return keep(kept.get().map((account) => account.id === id ? { ...account, issuer: issuer.trim(), name: name.trim(), group: group.trim() } : account));
}
export function removeAccount(id: string): string { return keep(kept.get().filter((account) => account.id !== id)); }

// The key alone is not enough: the previous app may have it under two names, and none of what it has may be left behind.
function sameness(account: Account): string { return account.secret + " " + account.issuer + " " + account.name; }
// Brings what the app before this one has and this one does not, then reads it back from where it was written.
export function bringBefore(): { brought: number; problem: string } {
  const before = here().before, had = kept.get(), known = had.map(sameness), next = [...had];
  try {
    const text = before?.();
    if (text === undefined) return { brought: 0, problem: "O aplicativo anterior não foi encontrado" };
    for (const account of readOldAccounts(text)) {
      const secret = plainSecret(account.secret);
      const one = { ...account, secret };
      if (known.includes(sameness(one))) continue;
      known.push(sameness(one));
      next.push(one);
    }
  } catch (error) { return { brought: 0, problem: "Não foi possível ler o aplicativo anterior: " + said(error) }; }
  if (next.length === had.length) return { brought: 0, problem: "" };
  const problem = keep(next);
  if (problem !== "") return { brought: 0, problem };
  try {
    if (writtenAccounts(readAccounts(here().read() ?? "")) !== writtenAccounts(next)) return { brought: 0, problem: "O que foi salvo não confere com o que foi lido" };
  } catch (error) { return { brought: 0, problem: "Não foi possível conferir o que foi salvo: " + said(error) }; }
  return { brought: next.length - had.length, problem: "" };
}
