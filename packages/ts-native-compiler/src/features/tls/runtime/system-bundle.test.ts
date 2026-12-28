/** Where a Linux system's authorities are looked for: the variables of OpenSSL first, then each distribution's file. */
import { expect, test } from "bun:test";
import { systemBundle, systemReplaced } from "./system-bundle";

const PEM = (name: string): string => `# ${name}\n-----BEGIN CERTIFICATE-----\n${name}\n-----END CERTIFICATE-----\n`;
function found(files: Record<string, string>, variables: Record<string, string> = {}): string[] {
  return systemBundle({
    read: (path) => files[path] ?? null,
    list: (path) => Object.keys(files).filter((file) => file.startsWith(`${path}/`)).map((file) => file.slice(path.length + 1)).sort(),
    variable: (name) => variables[name] ?? "",
  });
}
const alpine = { "/etc/ssl/certs/ca-certificates.crt": PEM("alpine"), "/etc/ssl/cert.pem": PEM("link") };

test("each distribution's bundle is found, one of them", () => {
  expect(found(alpine)).toEqual([PEM("alpine")]);
  expect(found({ "/etc/pki/tls/certs/ca-bundle.crt": PEM("redhat") })).toEqual([PEM("redhat")]);
  expect(found({ "/etc/ssl/ca-bundle.pem": PEM("suse") })).toEqual([PEM("suse")]);
  expect(found({ "/etc/ssl/cert.pem": PEM("bare alpine") })).toEqual([PEM("bare alpine")]);
});
test("an empty bundle does not hide the next one", () => {
  expect(found({ "/etc/ssl/certs/ca-certificates.crt": "", "/etc/ssl/cert.pem": PEM("next") })).toEqual([PEM("next")]);
});
test("without a bundle, the directory of single files", () => {
  expect(found({ "/etc/ssl/certs/a.pem": PEM("a"), "/etc/ssl/certs/b.pem": PEM("b") })).toEqual([PEM("a"), PEM("b")]);
  expect(found({})).toEqual([]);
});
test("SSL_CERT_FILE and SSL_CERT_DIR replace the system's, even when they name nothing", () => {
  const files = { ...alpine, "/own/ca.pem": PEM("own"), "/one/x.pem": PEM("x"), "/two/y.pem": PEM("y") };
  expect(found(files, { SSL_CERT_FILE: "/own/ca.pem" })).toEqual([PEM("own")]);
  expect(found(files, { SSL_CERT_DIR: "/one:/two" })).toEqual([PEM("x"), PEM("y")]);
  expect(found(files, { SSL_CERT_FILE: "/own/ca.pem", SSL_CERT_DIR: "/one" })).toEqual([PEM("own"), PEM("x")]);
  expect(found(files, { SSL_CERT_FILE: "/missing" })).toEqual([]);
});
test("a program without authorities knows whether the variables took them away", () => {
  expect(systemReplaced((name) => name === "SSL_CERT_FILE" ? "/missing" : "")).toBe(true);
  expect(systemReplaced((name) => name === "SSL_CERT_DIR" ? "/missing" : "")).toBe(true);
  expect(systemReplaced(() => "")).toBe(false);
});
