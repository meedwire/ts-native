// What an account is, how it is kept and how it is found.
import "native:string";
import { JSON } from "native:json";
import { TOTP, URI } from "@meedwire/otpauth";
import { algorithmNamed, keyOf, plainSecret, type Key } from "./totp.ts";

export interface Account extends Key { id: string; issuer: string; name: string; group: string }
// An account before it is one: what a form or a link says.
export interface Draft extends Key { issuer: string; name: string; group: string }
export type Read = { draft: Draft; problem?: undefined } | { draft?: undefined; problem: string };

// As it is written, and as the app before this one wrote it (`accountName`). Anything may be missing.
interface Written { id?: string; issuer?: string; name?: string; accountName?: string; secret?: string; digits?: number; period?: number; algorithm?: string; group?: string; createdAt?: number }

// Always in the same order: the same accounts are the same text, wherever they came from.
export function writtenAccounts(all: Account[]): string {
  const accounts = all.map(({ id, issuer, name, group, secret, digits, period, algorithm }) => ({ id, issuer, name, group, secret, digits, period, algorithm }));
  return JSON.stringify({ version: 1, accounts });
}
export function readAccounts(text: string): Account[] {
  const { version, accounts } = JSON.parse<{ version?: number; accounts?: Written[] }>(text);
  if (version !== 1 || accounts === undefined) throw new Error("as contas foram gravadas por outra versão");
  return accounts.map(accountOf);
}
export function readOldAccounts(text: string): Account[] { return JSON.parse<Written[]>(text).map(accountOf); }
function accountOf(from: Written, at: number): Account {
  const algorithm = algorithmNamed(from.algorithm ?? "SHA1");
  if (algorithm === undefined) throw new Error("uma conta usa um algoritmo desconhecido");
  return {
    id: from.id ?? "account-" + at, issuer: from.issuer ?? "", name: from.name ?? from.accountName ?? "", secret: from.secret ?? "",
    digits: from.digits ?? 6, period: from.period ?? 30, algorithm, group: from.group ?? "",
  };
}

export function problemOf(draft: Draft): string {
  if (draft.issuer.trim() === "") return "Informe o serviço";
  if (draft.secret.trim() === "") return "Informe a chave secreta";
  if (keyOf(draft.secret) === undefined) return "A chave secreta não é válida";
  return "";
}

// Services write what `otpauth` does not take: fields of their own, `+` for a space, a key with spaces or hyphens, `SHA-1`.
function tidy(link: string): string {
  const [label = "", ...query] = link.split("?"), fields: string[] = [];
  for (const field of query.join("?").replaceAll("+", "%20").split("&")) {
    const equals = field.indexOf("=") + 1, name = field.slice(0, equals).toLowerCase(), value = field.slice(equals);
    if (name === "secret=") fields.push(name + plainSecret(decodeURIComponent(value)));
    else if (name === "algorithm=") fields.push(name + (algorithmNamed(decodeURIComponent(value)) ?? value));
    else if (name === "issuer=" || name === "digits=" || name === "period=") fields.push(field);
  }
  return label + "?" + fields.join("&");
}
// What is wrong with a link, by the part of it that `otpauth` names in its error.
const WRONG: [string, string][] = [
  ["'secret'", "A chave secreta não é válida"], ["'algorithm'", "Algoritmo não suportado"],
  ["'digits'", "Só há suporte a códigos de 6 a 8 dígitos"], ["'period'", "O período não é válido"],
];
// otpauth://totp/Issuer:account?secret=...&issuer=...&algorithm=SHA1&digits=6&period=30
export function readLink(link: string): Read {
  try {
    const one = URI.parse(tidy(link.trim()));
    if (!(one instanceof TOTP)) return { problem: "Link inválido" };
    const { digits, period } = one, algorithm = algorithmNamed(one.algorithm), name = one.label.trim(), issuer = one.issuer.trim();
    if (algorithm === undefined) return { problem: "Algoritmo não suportado" };
    if (digits < 6 || digits > 8) return { problem: "Só há suporte a códigos de 6 a 8 dígitos" };
    if (period < 5 || period > 300) return { problem: "O período não é válido" };
    const draft: Draft = { issuer: issuer === "" ? name : issuer, name, secret: one.secret.base32, digits, period, algorithm, group: "" };
    const problem = problemOf(draft);
    return problem === "" ? { draft } : { problem };
  } catch (error) {
    const said = error instanceof Error ? error.message : "";
    return { problem: WRONG.find(([part]) => said.includes(part))?.[1] ?? "Link inválido" };
  }
}

export function groupsOf(accounts: Account[]): string[] {
  const out: string[] = [];
  for (const { group } of accounts) if (group !== "" && !out.includes(group)) out.push(group);
  return out.sort();
}
export function found(accounts: Account[], text: string, group: string): Account[] {
  const words = text.toLowerCase().split(" ").filter((word) => word !== "");
  return accounts.filter((account) => {
    if (group !== "" && account.group !== group) return false;
    const about = (account.issuer + " " + account.name + " " + account.group).toLowerCase();
    return words.every((word) => about.includes(word));
  });
}
