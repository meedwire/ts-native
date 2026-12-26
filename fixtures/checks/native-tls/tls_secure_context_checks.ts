// native:tls: createSecureContext and createServer check their options as
// Node's SecureContext + configSecureContext (and Server.setSecureContext) do,
// in that order and with those errors: protocol method and version settings,
// option types and ranges, TLS 1.3 suite names, ECDH groups, the key against
// the certificate of its type (OpenSSL's "key values mismatch"), a cert with
// no PEM block. Valid settings pass. Compared with Node: name, code, message.
import tls from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, agent2Cert, agent2Key } from "./tls_keys.ts";

function check(label: string, run: () => void): void {
  try {
    run();
    console.log(label + ": ok");
  } catch (error) {
    if (!(error instanceof Error)) {
      console.log(label + ": not an Error");
      return;
    }
    const code = "code" in error ? String(error.code) : "undefined";
    console.log(label + ": " + error.name + " | " + code + " | " + error.message);
  }
}

check("empty", (): void => { tls.createSecureContext({}); });
check("no options", (): void => { tls.createSecureContext(); });
check("key and cert", (): void => { tls.createSecureContext({ key: agent1Key, cert: agent1Cert }); });
check("key mismatch", (): void => { tls.createSecureContext({ key: agent1Key, cert: agent2Cert }); });
check("key list mismatch", (): void => { tls.createSecureContext({ key: [agent2Key, agent1Key], cert: agent2Cert }); });
check("key pem object", (): void => { tls.createSecureContext({ key: [{ pem: agent2Key }], cert: agent2Cert }); });
check("cert without PEM", (): void => { tls.createSecureContext({ cert: "garbage" }); });
check("key without PEM", (): void => { tls.createSecureContext({ key: "garbage" }); });
check("ca without PEM", (): void => { tls.createSecureContext({ ca: "garbage" }); });
// @ts-expect-error a number is no certificate
check("cert number", (): void => { tls.createSecureContext({ cert: 5 }); });
// @ts-expect-error a number is no CA
check("ca list number", (): void => { tls.createSecureContext({ ca: [5] }); });
check("method blargh", (): void => { tls.createSecureContext({ secureProtocol: "blargh" }); });
check("method SSLv2", (): void => { tls.createSecureContext({ secureProtocol: "SSLv2_method" }); });
check("method SSLv3", (): void => { tls.createSecureContext({ secureProtocol: "SSLv3_client_method" }); });
check("method TLSv1_2", (): void => { tls.createSecureContext({ secureProtocol: "TLSv1_2_method" }); });
check("method empty", (): void => { tls.createSecureContext({ secureProtocol: "", minVersion: "TLSv1" }); });
check("method and min", (): void => { tls.createSecureContext({ secureProtocol: "TLSv1_method", minVersion: "TLSv1" }); });
check("method and max", (): void => { tls.createSecureContext({ secureProtocol: "TLSv1_method", maxVersion: "TLSv1.3" }); });
// @ts-expect-error no such version
check("min TLSv9", (): void => { tls.createSecureContext({ minVersion: "TLSv9" }); });
// @ts-expect-error a number is no version name
check("max number", (): void => { tls.createSecureContext({ maxVersion: 5 }); });
check("secureOptions 1.5", (): void => { tls.createSecureContext({ secureOptions: 1.5 }); });
check("honorCipherOrder", (): void => { tls.createSecureContext({ honorCipherOrder: true }); });
// @ts-expect-error a number is no cipher list
check("ciphers number", (): void => { tls.createSecureContext({ ciphers: 5 }); });
check("ciphers colon", (): void => { tls.createSecureContext({ ciphers: ":" }); });
check("ciphers bad suite", (): void => { tls.createSecureContext({ ciphers: "TLS_not_a_cipher" }); });
check("ciphers one good suite", (): void => { tls.createSecureContext({ ciphers: "TLS_not:TLS_AES_128_GCM_SHA256" }); });
check("ciphers TLS 1.2", (): void => { tls.createSecureContext({ ciphers: "ECDHE-RSA-AES128-GCM-SHA256" }); });
// @ts-expect-error a number is no group name
check("curve number", (): void => { tls.createSecureContext({ ecdhCurve: 5 }); });
check("curve nope", (): void => { tls.createSecureContext({ ecdhCurve: "nope" }); });
check("curve list", (): void => { tls.createSecureContext({ ecdhCurve: "X25519:P-256:secp384r1" }); });
check("curve optional", (): void => { tls.createSecureContext({ ecdhCurve: "?nope:P-256" }); });
check("curve trailing colon", (): void => { tls.createSecureContext({ ecdhCurve: "P-256:" }); });
check("sessionTimeout -1", (): void => { tls.createSecureContext({ sessionTimeout: -1 }); });
check("sessionTimeout 1.5", (): void => { tls.createSecureContext({ sessionTimeout: 1.5 }); });
check("sessionTimeout 2^31", (): void => { tls.createSecureContext({ sessionTimeout: 2147483648 }); });
check("ticketKeys 3", (): void => { tls.createSecureContext({ ticketKeys: Buffer.alloc(3) }); });
check("ticketKeys 48", (): void => { tls.createSecureContext({ ticketKeys: Buffer.alloc(48) }); });
check("sigalgs empty", (): void => { tls.createSecureContext({ sigalgs: "" }); });
// @ts-expect-error a number is no passphrase
check("passphrase number", (): void => { tls.createSecureContext({ passphrase: 4, key: agent1Key }); });
check("engine without engine", (): void => { tls.createSecureContext({ privateKeyIdentifier: "a" }); });
check("engine and key", (): void => { tls.createSecureContext({ privateKeyIdentifier: "a", privateKeyEngine: "b", key: agent1Key }); });
check("engine", (): void => { tls.createSecureContext({ privateKeyIdentifier: "a", privateKeyEngine: "b" }); });
// @ts-expect-error a number is no engine name
check("clientCertEngine number", (): void => { tls.createSecureContext({ clientCertEngine: 5 }); });
// @ts-expect-error a number is no DH parameter
check("dhparam number", (): void => { tls.createSecureContext({ dhparam: 5 }); });
// @ts-expect-error a number is no CRL
check("crl number", (): void => { tls.createSecureContext({ crl: 5 }); });
check("server sessionTimeout -100", (): void => { tls.createServer({ key: agent1Key, cert: agent1Cert, sessionTimeout: -100 }).close(); });
check("server sessionTimeout 0", (): void => { tls.createServer({ key: agent1Key, cert: agent1Cert, sessionTimeout: 0 }).close(); });
check("server ciphers bad suite", (): void => { tls.createServer({ key: agent2Key, cert: agent2Cert, ciphers: "TLS_not_a_cipher" }).close(); });
check("server key mismatch", (): void => { tls.createServer({ key: agent2Key, cert: agent1Cert }).close(); });
// @ts-expect-error a number is no SNICallback
check("server SNICallback number", (): void => { tls.createServer({ SNICallback: 5 }).close(); });
