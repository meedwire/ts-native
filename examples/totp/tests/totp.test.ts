import { expect, test } from "bun:test";
import { found, groupsOf, readAccounts, readLink, readOldAccounts, writtenAccounts, type Account } from "../src/accounts.ts";
import { Secret } from "@meedwire/otpauth";
import { codeAt, keyOf, secondsLeft, spaced, type Algorithm } from "../src/totp.ts";

// RFC 6238, appendix B. The key has the length of the hash.
test("the codes of the RFC", () => {
  const ten = "1234567890", keys: [Algorithm, string][] = [["SHA1", ten.repeat(2)], ["SHA256", ten.repeat(3) + "12"], ["SHA512", ten.repeat(6) + "1234"]];
  const wanted: [number, string[]][] = [
    [59, ["94287082", "46119246", "90693936"]], [1111111109, ["07081804", "68084774", "25091201"]], [1111111111, ["14050471", "67062674", "99943326"]],
    [1234567890, ["89005924", "91819424", "93441116"]], [2000000000, ["69279037", "90698825", "38618901"]], [20000000000, ["65353130", "77737706", "47863826"]],
  ];
  for (const [seconds, codes] of wanted) for (const [i, [algorithm, key]] of keys.entries()) expect(codeAt({ secret: Secret.fromLatin1(key).base32, digits: 8, period: 30, algorithm }, seconds)).toBe(codes[i]!);
});
test("keys as people write them", () => {
  expect(keyOf("jbsw y3dp-ehpk 3pxp")?.base32).toBe("JBSWY3DPEHPK3PXP");
  expect(keyOf("JBSWY3DPEHPK3PXP====")?.base32).toBe("JBSWY3DPEHPK3PXP");
  expect(keyOf("JBSWY3DPEBLW64TMMQ")?.utf8).toBe("Hello World");
  for (const wrong of ["", "JBSW1", "chave ção"]) expect(keyOf(wrong)).toBeUndefined();
  expect(codeAt({ secret: "0", digits: 6, period: 30, algorithm: "SHA1" }, 0)).toBeUndefined();
  expect([secondsLeft(30, 59), secondsLeft(30, 60)]).toEqual([1, 30]);
  expect([spaced("123456"), spaced("12345678")]).toEqual(["123 456", "1234 5678"]);
});
test("links", () => {
  expect(readLink("otpauth://totp/ACME%20Co:john@example.com?secret=hxdm%20vjec&issuer=ACME%20Co&algorithm=SHA512&digits=8&period=60").draft)
    .toEqual({ issuer: "ACME Co", name: "john@example.com", secret: "HXDMVJEC", digits: 8, period: 60, algorithm: "SHA512", group: "" });
  expect(readLink("otpauth://totp/me+tag@example.com?secret=JBSWY3DP").draft).toEqual({ issuer: "me+tag@example.com", name: "me+tag@example.com", secret: "JBSWY3DP", digits: 6, period: 30, algorithm: "SHA1", group: "" });
  expect(readLink("otpauth://totp/a?secret=jbsw-y3dp&issuer=ACME+Co&algorithm=SHA-256").draft).toEqual({ issuer: "ACME Co", name: "a", secret: "JBSWY3DP", digits: 6, period: 30, algorithm: "SHA256", group: "" });
  for (const end of ["&", "&flag", "&image=https://x.com/a.png?v=1"]) expect(readLink("otpauth://totp/A:b?secret=JBSWY3DP" + end).draft?.secret).toBe("JBSWY3DP");
  for (const [end, problem] of [["secret=189", "A chave secreta não é válida"], ["secret=JBSWY3DP&digits=9", "Só há suporte a códigos de 6 a 8 dígitos"], ["secret=JBSWY3DP&period=1", "O período não é válido"], ["secret=JBSWY3DP&algorithm=MD5", "Algoritmo não suportado"], ["secret=%", "Link inválido"]]) expect(readLink("otpauth://totp/A:b?" + end).problem).toBe(problem!);
  for (const wrong of ["", "https://example.com", "otpauth://hotp/A:b?secret=JBSWY3DP&counter=1", "otpauth://totp/A:b", "otpauth://totp/A:b?secret=189", "otpauth://totp/A:b?secret=JBSWY3DP&digits=x",
    "otpauth://totp/A:b?secret=JBSWY3DP&period=0", "otpauth://totp/A:b?secret=JBSWY3DP&algorithm=MD5"]) expect(readLink(wrong).problem).toBeString();
});
test("kept and found", () => {
  const account = (id: string, issuer: string, name: string, group: string): Account => ({ id, issuer, name, group, secret: "JBSWY3DP", digits: 6, period: 30, algorithm: "SHA1" });
  const all = [account("a", "GitHub", "leo", "Work"), account("b", "Banco São João", "leo@casa", ""), account("c", "AWS", "root", "Cloud")];
  expect(readAccounts(writtenAccounts(all))).toEqual(all);
  expect(() => readAccounts("{}")).toThrow();
  expect(groupsOf(all)).toEqual(["Cloud", "Work"]);
  expect(found(all, "LEO", "").map(({ id }) => id)).toEqual(["a", "b"]);
  expect(found(all, "são leo", "").map(({ id }) => id)).toEqual(["b"]);
  expect(found(all, "", "Cloud").map(({ id }) => id)).toEqual(["c"]);
  expect(readOldAccounts('[{"id":"1","issuer":"X","accountName":"y","secret":"JBSWY3DP","digits":6,"period":30,"algorithm":"SHA1","createdAt":1}]'))
    .toEqual([{ id: "1", issuer: "X", name: "y", secret: "JBSWY3DP", digits: 6, period: 30, algorithm: "SHA1", group: "" }]);
});
