/**
 * native:tls runtime: Node's tls over the TLS core in ./core. A TLSSocket is a
 * net.Socket whose bytes go through a transport net.Socket: the handshake runs
 * on the transport's 'data' (core/tls13/client-handshake, server-engine), then
 * application records are sealed on _write and opened into push(). Trust is
 * judged the way Node's _tls_wrap does: the chain against `ca` (OpenSSL's
 * verify error codes), then checkServerIdentity; rejectUnauthorized decides.
 *
 * TLS 1.3 and 1.2, with AES-128-GCM over X25519 or P-256; this end's keys are RSA or
 * ECDSA P-256. Top-level names carry the __ntsc_tls_ prefix.
 */
import { EventEmitter } from "native:events";
import { __ntsc_net_Server, __ntsc_net_Socket, __ntsc_net_bind_signal } from "native:net";
import { __ntsc_stream_Duplex } from "native:stream";
import { __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_process_emit_warning, __ntsc_process_env_value, __ntsc_process_queue_tick, __ntsc_process_set_immediate } from "native:process";
import { __ntsc_errors_inspect_string, __ntsc_errors_invalid_arg_type, __ntsc_errors_invalid_arg_value, __ntsc_errors_json_string, __ntsc_errors_out_of_range, __ntsc_errors_received } from "native:errors";
import { __ntsc_array_push_native, __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api } from "native:ts";
import { Date } from "native:date";
import { stringFromByte as __ntsc_tls_byte } from "native:string";
import { Bytes } from "./core/bytes";
import { randomBytes } from "./core/random";
import { __ntsc_tls_bundled_roots } from "./root-certificates";
import { __ntsc_tls_system_ders } from "./system-certificates.platform";
import { __ntsc_tls_openssl_cipher_aliases, __ntsc_tls_openssl_ciphers } from "./openssl-ciphers";
import { __ntsc_tls_read_file } from "./read-file";
import { systemReplaced } from "./system-bundle";
import { wipe } from "./core/tls/crypto";
import { EcP256PrivateKey, isEcPkcs8, parseEcPrivateKeyDer } from "./core/tls/p256";
import { RsaPrivateKeyCt } from "./core/tls/rsa-sign-ct";
import { CertificateSigner } from "./core/tls/signer";
import type { ClientIdentity } from "./core/tls/signer";
import { GROUP_X25519 } from "./core/tls/ecdhe";
import { TLS12, TLS13, type RecordTraffic, type VersionRange } from "./core/tls/record-traffic";
import { ECDHE_RSA_AES128_GCM, plaintextAlert } from "./core/tls12/messages";
import { exportMaterial as __ntsc_tls12_export_material } from "./core/tls12/key-schedule";
import { ParsedX509Certificate, parseIpv4, parseIpv6, parseX509Certificate } from "./core/tls/x509";
import { __ntsc_crypto_bytes, __ntsc_crypto_text } from "../../crypto/runtime/byte-string";
import {
  __ntsc_crypto_X509Certificate, __ntsc_x509_canonical_ip, __ntsc_x509_certificate_of_der, __ntsc_x509_issued_by,
  __ntsc_x509_issuer_name, __ntsc_x509_legacy_object, __ntsc_x509_pem_blocks, __ntsc_x509_pem_of_der, __ntsc_x509_pkcs1_to_pkcs8,
  __ntsc_x509_self_issued,
} from "../../crypto/runtime/x509";
import { ClientHandshake } from "./core/tls13/client-handshake";
import { ServerHandshake } from "./core/tls13/server-engine";
import type { ClientAuthPolicy } from "./core/tls13/server-client-auth";
import { Tls13Traffic, TLS13_CIPHERTEXT_LIMIT, TLS13_KEY_UPDATE_AFTER_RECORDS } from "./core/tls13/records";
import { nextApplicationTraffic } from "./core/tls13/traffic-factory";
import { exportKeyingMaterial as __ntsc_tls_export_keying_material, keylogHex } from "./core/tls13/key-schedule";
import { chainVerdict } from "./core/tls/chain-verdict";

type __NtscTlsListener = (...args: unknown[]) => void;

const __NTSC_TLS_RECORD_PLAINTEXT = 16384;

function __ntsc_tls_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

function __ntsc_tls_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_tls_number_option(options: unknown, key: string): number | undefined {
  const value = __ntsc_tls_option(options, key);
  return typeof value === "number" ? value : undefined;
}

function __ntsc_tls_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_tls_set(error, "code", code);
  return error;
}

function __ntsc_tls_range_error(code: string, message: string): RangeError {
  const error = new RangeError(message);
  __ntsc_tls_set(error, "code", code);
  return error;
}

function __ntsc_tls_error(code: string, message: string): Error {
  const error = new Error(message);
  __ntsc_tls_set(error, "code", code);
  return error;
}

// --- bytes ------------------------------------------------------------------------------

/** A string, Buffer or array of either (Node's key/cert/ca option) as byte strings. */
function __ntsc_tls_pem_inputs(value: unknown): string[] {
  const out: string[] = [];
  if (value === undefined || value === null) return out;
  if (Array.isArray(value)) {
    const list = value as unknown[];
    let index = 0;
    while (index < list.length) {
      const nested = __ntsc_tls_pem_inputs(list[index]);
      let at = 0;
      while (at < nested.length) {
        __ntsc_array_push_native(out, nested[at]!);
        at += 1;
      }
      index += 1;
    }
    return out;
  }
  if (typeof value === "string") __ntsc_array_push_native(out, value);
  else if (value instanceof Uint8Array) __ntsc_array_push_native(out, __ntsc_buffer_byte_string(value));
  return out;
}

/** Bytes as a byte string (String.fromCharCode would UTF-8 encode values above 127). */
function __ntsc_tls_byte_string(values: number[]): string {
  let out = "";
  let index = 0;
  while (index < values.length) {
    out += __ntsc_tls_byte(values[index]!);
    index += 1;
  }
  return out;
}

/** The scalar of an EC key's DER: P-256 only, any other curve is refused with ERR_TLS_EC_CURVE_UNSUPPORTED. */
function __ntsc_tls_ec_scalar(der: Bytes): Bytes {
  try { return parseEcPrivateKeyDer(der); } catch (error) {
    if (error instanceof Error && error.message === "P256_CURVE_UNSUPPORTED") {
      throw __ntsc_tls_error("ERR_TLS_EC_CURVE_UNSUPPORTED", "ts-native signs TLS handshakes with P-256 EC keys only");
    }
    throw __ntsc_tls_error("ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  }
}

/** The signer of an EC key from its DER (SEC1 or PKCS#8, owned: wiped here). */
function __ntsc_tls_ec_signer(der: Bytes): CertificateSigner {
  const scalar = __ntsc_tls_ec_scalar(der);
  try { return CertificateSigner.ofEc(new EcP256PrivateKey(scalar)); }
  catch (error) { throw __ntsc_tls_error("ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported"); }
  finally { wipe(scalar); wipe(der); }
}

/** The private key from PEM: RSA (PKCS#1 or PKCS#8) or EC P-256 (SEC1 `EC PRIVATE KEY` or PKCS#8 id-ecPublicKey). */
function __ntsc_tls_private_key(value: unknown): CertificateSigner {
  const inputs = __ntsc_tls_pem_inputs(value);
  let index = 0;
  while (index < inputs.length) {
    const pkcs8 = __ntsc_x509_pem_blocks(inputs[index]!, "PRIVATE KEY");
    if (pkcs8.length > 0) {
      if (isEcPkcs8(pkcs8[0]!)) return __ntsc_tls_ec_signer(pkcs8[0]!);
      return CertificateSigner.ofRsa(new RsaPrivateKeyCt(pkcs8[0]!));
    }
    const sec1 = __ntsc_x509_pem_blocks(inputs[index]!, "EC PRIVATE KEY");
    if (sec1.length > 0) return __ntsc_tls_ec_signer(sec1[0]!);
    const pkcs1 = __ntsc_x509_pem_blocks(inputs[index]!, "RSA PRIVATE KEY");
    if (pkcs1.length > 0) {
      const wrapped = __ntsc_crypto_bytes(__ntsc_x509_pkcs1_to_pkcs8(__ntsc_crypto_text(pkcs1[0]!)));
      wipe(pkcs1[0]!);
      return CertificateSigner.ofRsa(new RsaPrivateKeyCt(wrapped));
    }
    index += 1;
  }
  throw __ntsc_tls_error("ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
}

function __ntsc_tls_certificates(value: unknown): Bytes[] {
  const out: Bytes[] = [];
  const inputs = __ntsc_tls_pem_inputs(value);
  let index = 0;
  while (index < inputs.length) {
    const blocks = __ntsc_x509_pem_blocks(inputs[index]!, "CERTIFICATE");
    let at = 0;
    while (at < blocks.length) {
      __ntsc_array_push_native(out, blocks[at]!);
      at += 1;
    }
    index += 1;
  }
  return out;
}

// --- trust, as Node's _tls_wrap sees it ---------------------------------------------------

function __ntsc_tls_verify_error(code: string): Error {
  let message = code;
  if (code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE") message = "unable to verify the first certificate";
  else if (code === "DEPTH_ZERO_SELF_SIGNED_CERT") message = "self-signed certificate";
  else if (code === "SELF_SIGNED_CERT_IN_CHAIN") message = "self-signed certificate in certificate chain";
  else if (code === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY") message = "unable to get local issuer certificate";
  else if (code === "CERT_HAS_EXPIRED") message = "certificate has expired";
  else if (code === "CERT_NOT_YET_VALID") message = "certificate is not yet valid";
  else if (code === "PATH_LENGTH_EXCEEDED") message = "path length constraint exceeded";
  else if (code === "UNABLE_TO_GET_ISSUER_CERT") message = "unable to get issuer certificate";
  else if (code === "CERT_SIGNATURE_FAILURE") message = "certificate signature failure";
  else if (code === "CERT_CHAIN_TOO_LONG") message = "certificate chain too long";
  else if (code === "INVALID_PURPOSE") message = "unsuitable certificate purpose";
  // Node has no name for these two and calls both UNSPECIFIED.
  else if (code === "KEYUSAGE_NO_CERTSIGN") return __ntsc_tls_error("UNSPECIFIED", "key usage does not include certificate signing");
  else if (code === "PERMITTED_VIOLATION") return __ntsc_tls_error("UNSPECIFIED", "permitted subtree violation");
  return __ntsc_tls_error(code, message);
}

/** Splits on every occurrence of `separator` (String#split, which runtimes do not use). */
function __ntsc_tls_split(text: string, separator: string, limit: number): string[] {
  const out: string[] = [];
  let from = 0;
  while (out.length < limit) {
    const at = text.byteIndexOf(separator, from);
    if (at < 0) {
      __ntsc_array_push_native(out, text.byteSlice(from));
      break;
    }
    __ntsc_array_push_native(out, text.byteSlice(from, at));
    from = at + separator.byteLength;
  }
  return out;
}

function __ntsc_tls_unfqdn(host: string): string {
  return host.byteLength > 0 && host.byteAt(host.byteLength - 1) === 46 ? host.byteSlice(0, host.byteLength - 1) : host;
}

/** Node's splitHost: unfqdn, A-Z lowered (only those), split on dots. */
function __ntsc_tls_split_host(host: string): string[] {
  const plain = __ntsc_tls_unfqdn(host);
  let lowered = "";
  let index = 0;
  while (index < plain.byteLength) {
    const code = plain.byteAt(index);
    lowered += code >= 65 && code <= 90 ? __ntsc_tls_byte(code + 32) : plain.byteSlice(index, index + 1);
    index += 1;
  }
  return __ntsc_tls_split(lowered, ".", 1 << 30);
}

/** Node's check(): one presented name against the host's labels. */
function __ntsc_tls_check_name(hostParts: string[], pattern: string, wildcards: boolean): boolean {
  if (pattern.byteLength === 0) return false;
  const patternParts = __ntsc_tls_split_host(pattern);
  if (hostParts.length !== patternParts.length) return false;
  let index = 0;
  while (index < patternParts.length) {
    const part = patternParts[index]!;
    if (part.byteLength === 0) return false;
    // IDNA U-labels, controls and blanks never match (/[^!-\u007F]/u).
    let at = 0;
    while (at < part.byteLength) {
      const code = part.byteAt(at);
      if (code < 33 || code > 127) return false;
      at += 1;
    }
    index += 1;
  }
  index = hostParts.length - 1;
  while (index > 0) {
    if (hostParts[index] !== patternParts[index]) return false;
    index -= 1;
  }
  const hostSubdomain = hostParts[0]!;
  const patternSubdomain = patternParts[0]!;
  const pieces = __ntsc_tls_split(patternSubdomain, "*", 3);
  if (pieces.length === 1 || patternSubdomain.byteIndexOf("xn--") >= 0) return hostSubdomain === patternSubdomain;
  if (!wildcards) return false;
  if (pieces.length > 2) return false;
  if (patternParts.length <= 2) return false;
  const prefix = pieces[0]!;
  const suffix = pieces[1]!;
  if (prefix.byteLength + suffix.byteLength > hostSubdomain.byteLength) return false;
  if (!hostSubdomain.startsWith(prefix)) return false;
  return hostSubdomain.endsWith(suffix);
}

/** Node's tls.checkServerIdentity(hostname, cert): an Error, or undefined when the name matches. */
function __ntsc_tls_checkServerIdentity(hostnameInput: unknown, cert: unknown): Error | undefined {
  const subject = __ntsc_tls_option(cert, "subject");
  const altNamesValue = __ntsc_tls_option(cert, "subjectaltname");
  const altNames = typeof altNamesValue === "string" ? altNamesValue : "";
  const dnsNames: string[] = [];
  const ips: string[] = [];
  if (altNames.byteLength > 0) {
    const names = __ntsc_tls_split(altNames, ", ", 1 << 30);
    let index = 0;
    while (index < names.length) {
      const name = names[index]!;
      if (name.startsWith("DNS:")) __ntsc_array_push_native(dnsNames, name.byteSlice(4));
      else if (name.startsWith("IP Address:")) {
        // Node's canonicalizeIP gives undefined (an empty entry of the message) for text that is no address, e.g. "8.8.8.0/24".
        const text = name.byteSlice(11);
        __ntsc_array_push_native(ips, parseIpv4(text) !== null || parseIpv6(text) !== null ? __ntsc_x509_canonical_ip(text) : "");
      }
      index += 1;
    }
  }
  let valid = false;
  let reason = "Unknown reason";
  const hostname = __ntsc_tls_unfqdn("" + hostnameInput);
  const cnValue = __ntsc_tls_option(subject, "CN");
  if (parseIpv4(hostname) !== null || parseIpv6(hostname) !== null) {
    const canonical = __ntsc_x509_canonical_ip(hostname);
    let index = 0;
    while (index < ips.length && !valid) {
      if (ips[index] === canonical) valid = true;
      index += 1;
    }
    if (!valid) reason = "IP: " + hostname + " is not in the cert's list: " + ips.join(", ");
  } else if (dnsNames.length > 0 || (typeof cnValue === "string" && cnValue.byteLength > 0) || Array.isArray(cnValue)) {
    const hostParts = __ntsc_tls_split_host(hostname);
    if (dnsNames.length > 0) {
      let index = 0;
      while (index < dnsNames.length && !valid) {
        if (__ntsc_tls_check_name(hostParts, dnsNames[index]!, true)) valid = true;
        index += 1;
      }
      if (!valid) reason = "Host: " + hostname + ". is not in the cert's altnames: " + altNames;
    } else {
      let shown = "";
      if (Array.isArray(cnValue)) {
        const list = cnValue as unknown[];
        let index = 0;
        while (index < list.length) {
          const cn = list[index];
          if (typeof cn === "string" && __ntsc_tls_check_name(hostParts, cn, true)) valid = true;
          shown += (index > 0 ? "," : "") + (typeof cn === "string" ? cn : "");
          index += 1;
        }
      } else {
        shown = cnValue as string;
        valid = __ntsc_tls_check_name(hostParts, shown, true);
      }
      if (!valid) reason = "Host: " + hostname + ". is not cert's CN: " + shown;
    }
  } else {
    reason = "Cert does not contain a DNS name";
  }
  if (valid) return undefined;
  const error = __ntsc_tls_error("ERR_TLS_CERT_ALTNAME_INVALID", "Hostname/IP does not match certificate's altnames: " + reason);
  __ntsc_tls_set(error, "reason", reason);
  __ntsc_tls_set(error, "host", hostname);
  __ntsc_tls_set(error, "cert", cert);
  return error;
}

// --- CA certificates (Node's lib/tls.js) -----------------------------------------------------

/** The DER of every certificate in `value` (PEM text, Buffer or a list), in order, duplicates dropped. */
function __ntsc_tls_der_texts(value: unknown): string[] {
  const out: string[] = [];
  const blocks = __ntsc_tls_certificates(value);
  let index = 0;
  while (index < blocks.length) {
    const der = __ntsc_crypto_text(blocks[index]!);
    blocks[index]!.close();
    if (out.indexOf(der) < 0) __ntsc_array_push_native(out, der);
    index += 1;
  }
  return out;
}

let __ntsc_tls_extra_cache: string[] | null = null;
let __ntsc_tls_system_cache: string[] | null = null;
let __ntsc_tls_default_cache: string[] | null = null;
/** setDefaultCACertificates: the DER of the store that replaces the default (Node's resetRootCertStore). */
let __ntsc_tls_user_roots: string[] | null = null;
/** The DER of a store's certificates and of their names, parsed once (verification compares subjects first). */
interface __NtscTlsStore {
  ders: string[];
  subjects: string[];
  issuers: string[];
}
let __ntsc_tls_default_store: __NtscTlsStore | null = null;
/** What the global `fetch` and `WebSocket` trust where their client is this one (features/web, own-line.ts). */
let __ntsc_tls_network_store: __NtscTlsStore | null = null;

function __ntsc_tls_variable(name: string): string {
  const value = __ntsc_process_env_value(name);
  return value === undefined ? "" : value;
}

/** NODE_EXTRA_CA_CERTS, read once (Node reads it at startup; a file it cannot load is ignored). */
function __ntsc_tls_extra_certificates(): string[] {
  const cached = __ntsc_tls_extra_cache;
  if (cached !== null) return cached;
  const out: string[] = [];
  const file = __ntsc_process_env_value("NODE_EXTRA_CA_CERTS");
  if (file !== undefined && file.length > 0) {
    try {
      const ders = __ntsc_tls_der_texts(__ntsc_tls_read_file(file));
      let index = 0;
      while (index < ders.length) {
        __ntsc_array_push_native(out, __ntsc_x509_pem_of_der(ders[index]!));
        index += 1;
      }
    } catch (error) {
      // Node prints a warning at startup and goes on without them.
    }
  }
  __ntsc_tls_extra_cache = out;
  return out;
}

/** What the system trusts (the macOS Keychain, Linux's PEM files), read on the first use. */
function __ntsc_tls_system_certificates(): string[] {
  const cached = __ntsc_tls_system_cache;
  if (cached !== null) return cached;
  const out: string[] = [];
  const ders = __ntsc_tls_system_ders();
  let index = 0;
  while (index < ders.length) {
    const pem = __ntsc_x509_pem_of_der(__ntsc_crypto_text(ders[index]!));
    ders[index]!.close();
    if (out.indexOf(pem) < 0) __ntsc_array_push_native(out, pem);
    index += 1;
  }
  __ntsc_tls_system_cache = out;
  return out;
}

/** Node's cacheDefaultCACertificates: the bundled roots, the system's with NODE_USE_SYSTEM_CA=1 and NODE_EXTRA_CA_CERTS, or the store set. */
function __ntsc_tls_default_certificates(): string[] {
  const cached = __ntsc_tls_default_cache;
  if (cached !== null) return cached;
  const out: string[] = [];
  const user = __ntsc_tls_user_roots;
  if (user !== null) {
    let index = 0;
    while (index < user.length) {
      __ntsc_array_push_native(out, __ntsc_x509_pem_of_der(user[index]!));
      index += 1;
    }
  } else {
    let index = 0;
    while (index < __ntsc_tls_bundled_roots.length) {
      __ntsc_array_push_native(out, __ntsc_tls_bundled_roots[index]!);
      index += 1;
    }
    if (__ntsc_process_env_value("NODE_USE_SYSTEM_CA") === "1") {
      const system = __ntsc_tls_system_certificates();
      index = 0;
      while (index < system.length) {
        __ntsc_array_push_native(out, system[index]!);
        index += 1;
      }
    }
    const extra = __ntsc_tls_extra_certificates();
    index = 0;
    while (index < extra.length) {
      __ntsc_array_push_native(out, extra[index]!);
      index += 1;
    }
  }
  __ntsc_tls_default_cache = out;
  return out;
}

function __ntsc_tls_getCACertificates(type?: unknown): string[] {
  const kind = type === undefined ? "default" : type;
  if (typeof kind !== "string") {
    const error = new TypeError("The \"type\" argument must be of type string. Received " + __ntsc_errors_received(kind));
    __ntsc_tls_set(error, "code", "ERR_INVALID_ARG_TYPE");
    throw error;
  }
  if (kind === "default") return __ntsc_tls_default_certificates();
  if (kind === "bundled") return __ntsc_tls_bundled_roots;
  if (kind === "extra") return __ntsc_tls_extra_certificates();
  if (kind === "system") return __ntsc_tls_system_certificates();
  const error = new TypeError("The argument 'type' is invalid. Received " + __ntsc_errors_inspect_string(kind));
  __ntsc_tls_set(error, "code", "ERR_INVALID_ARG_VALUE");
  throw error;
}

/** Node's setDefaultCACertificates(certs): the default store becomes these certificates. */
function __ntsc_tls_setDefaultCACertificates(certs: unknown): void {
  if (!Array.isArray(certs)) {
    const error = new TypeError("The \"certs\" argument must be an instance of Array. Received " + __ntsc_errors_received(certs));
    __ntsc_tls_set(error, "code", "ERR_INVALID_ARG_TYPE");
    throw error;
  }
  const list: unknown[] = [];
  let index = 0;
  while (index < (certs as unknown[]).length) {
    let cert = (certs as unknown[])[index];
    // Any ArrayBufferView (a DataView, another typed array) is its bytes, as in Node.
    if (typeof cert !== "string" && !(cert instanceof Uint8Array) && ArrayBuffer.isView(cert)) {
      const view = cert as Uint8Array;
      cert = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    }
    __ntsc_array_push_native(list, cert);
    if (typeof cert !== "string" && !(cert instanceof Uint8Array)) {
      const error = new TypeError("The \"certs[" + index + "]\" argument must be of type string or an instance of ArrayBufferView. Received " + __ntsc_errors_received(cert));
      __ntsc_tls_set(error, "code", "ERR_INVALID_ARG_TYPE");
      throw error;
    }
    index += 1;
  }
  __ntsc_tls_user_roots = __ntsc_tls_der_texts(list);
  __ntsc_tls_default_cache = null;
  __ntsc_tls_default_store = null;
  __ntsc_tls_network_store = null;
}

/** The certificates of `pems` with the name of each and of who signed it. */
function __ntsc_tls_store_of(pems: string[]): __NtscTlsStore {
  const ders = __ntsc_tls_der_texts(pems);
  const subjects: string[] = [];
  const issuers: string[] = [];
  let index = 0;
  while (index < ders.length) {
    let subject = "";
    let issuer = "";
    const bytes = __ntsc_crypto_bytes(ders[index]!);
    try {
      const parsed = parseX509Certificate(bytes);
      try {
        const name = parsed.subjectDer();
        subject = __ntsc_crypto_text(name);
        name.close();
        const above = parsed.issuerDer();
        issuer = __ntsc_crypto_text(above);
        above.close();
      } finally { parsed.close(); }
    } catch (error) {
      subject = "";
    } finally { bytes.close(); }
    __ntsc_array_push_native(subjects, subject);
    __ntsc_array_push_native(issuers, issuer);
    index += 1;
  }
  return { ders, subjects, issuers };
}

/**
 * The store a connection is checked against, parsed once until it changes. A
 * connection of `fetch` trusts what the system does, as on the other systems,
 * and NODE_EXTRA_CA_CERTS; the default store when the system has none (a
 * container without certificates) or the program set its own.
 */
function __ntsc_tls_store(options: unknown): __NtscTlsStore {
  if (__ntsc_tls_option(options, "__ntsc_store") === "network") {
    if (__ntsc_tls_network_store !== null) return __ntsc_tls_network_store;
    const system = __ntsc_tls_user_roots === null ? __ntsc_tls_system_certificates() : [];
    // Without authorities in the system, the bundled ones; not when the variables named others, even if none of those can be read.
    const named = __ntsc_tls_user_roots === null && systemReplaced(__ntsc_tls_variable);
    const store = __ntsc_tls_store_of(system.length > 0 || named ? system.concat(__ntsc_tls_extra_certificates()) : __ntsc_tls_default_certificates());
    __ntsc_tls_network_store = store;
    return store;
  }
  if (__ntsc_tls_default_store !== null) return __ntsc_tls_default_store;
  const store = __ntsc_tls_store_of(__ntsc_tls_default_certificates());
  __ntsc_tls_default_store = store;
  return store;
}

/** The options a secure context was made from (createSecureContext keeps them), else the options themselves. */
function __ntsc_tls_context_options(options: unknown): unknown {
  const secureContext = __ntsc_tls_option(options, "secureContext");
  const made = __ntsc_tls_option(secureContext, "context");
  return made !== undefined && made !== null ? made : options;
}

/**
 * Node: `options.secureContext || createSecureContext(options)`; the CA
 * certificates it trusts. A `ca` replaces the default store; without one the
 * default store's certificates whose subject is one of `issuers` (who signed
 * each presented certificate) are the candidates, and those above them when the
 * store has an intermediate.
 */
function __ntsc_tls_anchors(options: unknown, issuers: string[]): Bytes[] {
  const ca = __ntsc_tls_option(__ntsc_tls_context_options(options), "ca");
  if (ca !== undefined && ca !== null) return __ntsc_tls_certificates(ca);
  const out: Bytes[] = [];
  const store = __ntsc_tls_store(options);
  const ders = store.ders;
  const subjects = store.subjects;
  const wanted: string[] = [];
  let index = 0;
  while (index < issuers.length) {
    __ntsc_array_push_native(wanted, issuers[index]!);
    index += 1;
  }
  let at = 0;
  while (at < wanted.length) {
    if (wanted.indexOf(wanted[at]!) === at) {
      index = 0;
      while (index < ders.length) {
        if (subjects[index]! === wanted[at]!) {
          __ntsc_array_push_native(out, __ntsc_crypto_bytes(ders[index]!));
          __ntsc_array_push_native(wanted, store.issuers[index]!);
        }
        index += 1;
      }
    }
    at += 1;
  }
  return out;
}

/** The issuer name DER of each certificate of a presented chain. */
function __ntsc_tls_chain_issuers(chain: Bytes[]): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < chain.length) {
    try {
      const parsed = parseX509Certificate(chain[index]!);
      try {
        const name = parsed.issuerDer();
        __ntsc_array_push_native(out, __ntsc_crypto_text(name));
        name.close();
      } finally { parsed.close(); }
    } catch (error) {
      // Not a certificate this parser takes: the verification itself refuses the chain.
    }
    index += 1;
  }
  return out;
}

/** Node's `verifyError.code || verifyError.message`. */
function __ntsc_tls_code_of(failure: unknown): string {
  const code = __ntsc_tls_option(failure, "code");
  if (typeof code === "string" && code.byteLength > 0) return code;
  const message = __ntsc_tls_option(failure, "message");
  return typeof message === "string" ? message : "" + failure;
}

// --- TLSSocket ------------------------------------------------------------------------------

class __ntsc_tls_TLSSocket extends __ntsc_net_Socket {
  encrypted: boolean;
  authorized: boolean;
  authorizationError: string | null;
  alpnProtocol: string | false | null;
  servername: string | false | null;
  /** Node's internals the tests read. */
  _secureEstablished: boolean;
  secureConnecting: boolean;
  /** The stream under TLS: a net.Socket, or any Duplex (Node's JSStreamSocket). */
  __ntsc_transport: __ntsc_stream_Duplex;
  /** The transport when it is a net.Socket (connect, ref, addresses). */
  __ntsc_net: __ntsc_net_Socket | null;
  __ntsc_is_server: boolean;
  __ntsc_client: ClientHandshake | null;
  __ntsc_server_hs: ServerHandshake | null;
  /** Node's _SNICallback: the server's SNICallback option, or this socket's (a server socket made by hand). */
  __ntsc_sni_callback: unknown;
  /** What the server ALPNCallback threw or got wrong: it is the handshake's failure, not an "ERR_SSL_" wrapping of it. */
  __ntsc_alpn_failure: Error | null;
  /** The context an SNICallback chose (its certificate and key are borrowed by the handshake). */
  __ntsc_sni_context: __ntsc_tls_ServerContext | null;
  /** The SNICallback was called (once per handshake). */
  __ntsc_sni_requested: boolean;
  __ntsc_read_traffic: RecordTraffic | null;
  __ntsc_write_traffic: RecordTraffic | null;
  /** What the handshake agreed: the version, the suite and the group of the key exchange; 0 before it. */
  __ntsc_version: number;
  __ntsc_suite: number;
  __ntsc_group: number;
  /** Handshakes a TLS 1.2 peer asked for after the first; none is given. */
  __ntsc_renegotiations: number;
  __ntsc_input: string;
  __ntsc_secure: boolean;
  __ntsc_pending: { bytes: string; callback: (error?: unknown) => void }[];
  __ntsc_peer_chain: Bytes[];
  __ntsc_options: unknown;
  __ntsc_eof: boolean;
  __ntsc_transport_closed: boolean;
  /** Node's _controlReleased: a server socket handed to 'secureConnection' (clients always are). */
  __ntsc_released: boolean;
  /** Node's kConnectOptions: set by tls.connect, which alone judges the peer and emits 'secureConnect'. */
  __ntsc_connect_options: Record<string, unknown> | null;
  /** Node's _start() was called (tls.connect): the ClientHello goes once the transport connects. */
  __ntsc_started: boolean;
  /** The SNI to send (setServername). */
  __ntsc_sni: string;
  /** Node's kIsVerified / kPendingSession: 'session' waits for 'secureConnect'. */
  __ntsc_verified: boolean;
  __ntsc_pending_session: unknown;
  __ntsc_context: __ntsc_tls_ServerContext | null;
  __ntsc_last_session: unknown;
  /** exporter_master_secret once secure (exportKeyingMaterial). */
  __ntsc_exporter: Bytes | null;
  /** Node's `this.on('error', this._tlsError)`: until control is released an error is re-emitted as '_tlsError'. */
  __ntsc_tls_error_listener: (error: unknown) => void;

  /**
   * Node's `new tls.TLSSocket(socket?, options?)`: a net.Socket to wrap (its
   * allowHalfOpen and its 'connect' become this socket's), or none, and then
   * connect() opens the TCP connection. `context` is the tls.Server's (internal).
   */
  constructor(socket?: unknown, options?: unknown, context?: __ntsc_tls_ServerContext) {
    // Node wraps any other truthy socket in a JSStreamSocket, whose first use of it (stream.pause()) throws this TypeError.
    if (socket && !(socket instanceof __ntsc_net_Socket) && !(socket instanceof __ntsc_stream_Duplex) && typeof __ntsc_tls_option(socket, "pause") !== "function") {
      throw new TypeError("stream.pause is not a function");
    }
    const given = socket instanceof __ntsc_net_Socket ? socket : null;
    const stream = given === null && socket instanceof __ntsc_stream_Duplex ? socket : null;
    super({ allowHalfOpen: given !== null ? given.allowHalfOpen : stream !== null ? stream.allowHalfOpen : __ntsc_tls_option(options, "allowHalfOpen") === true, highWaterMark: __ntsc_tls_number_option(options, "highWaterMark") });
    const isServer = __ntsc_tls_option(options, "isServer") === true;
    const net = given !== null ? given : stream === null ? new __ntsc_net_Socket() : null;
    const transport: __ntsc_stream_Duplex = net !== null ? net : stream!;
    this.encrypted = true;
    this.authorized = false;
    this.authorizationError = null;
    this.alpnProtocol = null;
    this.servername = null;
    this._secureEstablished = false;
    this.secureConnecting = true;
    this.__ntsc_transport = transport;
    this.__ntsc_net = net;
    this.__ntsc_is_server = isServer;
    this.__ntsc_client = null;
    this.__ntsc_server_hs = null;
    this.__ntsc_sni_callback = undefined;
    this.__ntsc_alpn_failure = null;
    this.__ntsc_sni_context = null;
    this.__ntsc_sni_requested = false;
    this.__ntsc_read_traffic = null;
    this.__ntsc_write_traffic = null;
    this.__ntsc_version = 0;
    this.__ntsc_suite = 0;
    this.__ntsc_group = 0;
    this.__ntsc_renegotiations = 0;
    this.__ntsc_input = "";
    this.__ntsc_secure = false;
    this.__ntsc_pending = [];
    this.__ntsc_peer_chain = [];
    this.__ntsc_options = options;
    this.__ntsc_eof = false;
    this.__ntsc_transport_closed = false;
    this.__ntsc_released = false;
    this.__ntsc_connect_options = null;
    this.__ntsc_started = false;
    this.__ntsc_sni = "";
    this.__ntsc_verified = false;
    this.__ntsc_pending_session = null;
    this.__ntsc_context = null;
    this.__ntsc_last_session = undefined;
    this.__ntsc_exporter = null;
    this.__ntsc_tls_error_listener = (error: unknown): void => { this.emit("_tlsError", error); };
    this.on("error", this.__ntsc_tls_error_listener);
    // The TLS socket owns the end (its own allowHalfOpen): the TCP transport stays
    // half-open, so that close_notify can still go out after the peer's FIN, as it
    // does from Node's TLSWrap (never through a JS write that would be writeAfterFIN).
    transport.allowHalfOpen = true;
    transport.on("data", (chunk: unknown): void => {
      const bytes = typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
      this.__ntsc_received(bytes);
    });
    transport.on("end", (): void => {
      if (this.destroyed) return;
      if (!this.__ntsc_secure) {
        // Node: ECONNRESET when TCP ends before the handshake does; a tls.connect
        // socket's error carries where it was connecting (onConnectEnd).
        const error = __ntsc_tls_error("ECONNRESET", "Client network socket disconnected before secure TLS connection was established");
        const connectOptions = this.__ntsc_connect_options;
        if (connectOptions !== null) {
          __ntsc_tls_set(error, "path", connectOptions["path"]);
          __ntsc_tls_set(error, "host", connectOptions["host"]);
          __ntsc_tls_set(error, "port", connectOptions["port"]);
          __ntsc_tls_set(error, "localAddress", connectOptions["localAddress"]);
        }
        this.__ntsc_fail(error);
        return;
      }
      // The peer closed TCP; without close_notify the stream still ends.
      this.__ntsc_end_readable();
    });
    transport.on("error", (error: unknown): void => { this.__ntsc_fail(error); });
    transport.on("close", (): void => {
      this.__ntsc_transport_closed = true;
      if (!this.destroyed) this.destroy();
    });
    // Node's _init: connecting until the wrapped socket connects (no socket: assume connect()).
    // A Duplex is already "connected" (Node: JSStreamSocket).
    this.connecting = given !== null ? given.connecting || given.__ntsc_fd < 0 : stream === null;
    if (given !== null && this.connecting) transport.once("connect", (): void => { this.__ntsc_on_transport_connect(); });
    if (isServer) {
      // The tls.Server's context; a server socket made by hand reads its secure context, or its own key/cert.
      this.__ntsc_context = context !== undefined
        ? context
        : new __ntsc_tls_ServerContext(__ntsc_tls_context_options(options), __ntsc_tls_option(options, "ALPNProtocols"));
      // Node: the tls.Server hands its SNICallback to the socket; a socket made by hand has its own option.
      const sniCallback = context !== undefined ? __ntsc_tls_option(context.options, "SNICallback") : __ntsc_tls_option(options, "SNICallback");
      if (typeof sniCallback === "function") this.__ntsc_sni_callback = sniCallback;
      if (context === undefined) this.__ntsc_begin_server();
    }
    // A client socket made by hand sends no ClientHello: Node's handshake
    // starts in _start(), which only tls.connect calls (__ntsc_start).
    // Node: net.Socket({ signal: tlsOptions.signal }); bound once this socket is whole.
    const signal = __ntsc_tls_option(options, "signal");
    if (signal) __ntsc_net_bind_signal(this, signal);
  }

  __ntsc_on_transport_connect(): void {
    this.connecting = false;
    this.__ntsc_adopt_addresses();
    this.emit("connect");
    if (!this.__ntsc_is_server && this.__ntsc_started) this.__ntsc_begin_client();
  }

  /** Node's net.Socket#connect on the TLS socket: connects the TCP transport, then the ClientHello. */
  connect(...args: unknown[]): this {
    const rest: unknown[] = [];
    let index = 0;
    while (index < args.length) {
      const arg = args[index];
      if (typeof arg === "function") this.once("connect", arg as __NtscTlsListener);
      else __ntsc_array_push_native(rest, arg);
      index += 1;
    }
    const transport = this.__ntsc_net;
    if (transport === null) return this;
    this.connecting = true;
    transport.once("connect", (): void => { this.__ntsc_on_transport_connect(); });
    if (rest.length === 0) transport.connect();
    else if (rest.length === 1) transport.connect(rest[0]);
    else if (rest.length === 2) transport.connect(rest[0], rest[1]);
    else transport.connect(rest[0], rest[1], rest[2]);
    return this;
  }

  /** Node's setServername: the SNI of the ClientHello (clients, before the handshake). */
  setServername(name: unknown): void {
    if (typeof name !== "string") {
      const error = new TypeError("The \"name\" argument must be of type string. Received " + (name === null ? "null" : typeof name));
      __ntsc_tls_set(error, "code", "ERR_INVALID_ARG_TYPE");
      throw error;
    }
    if (this.__ntsc_is_server) {
      const error = new Error("Cannot issue SNI from a TLS server-side socket");
      __ntsc_tls_set(error, "code", "ERR_TLS_SNI_FROM_SERVER");
      throw error;
    }
    this.__ntsc_sni = name;
  }

  /** Node's _start(): the ClientHello now, or once the transport connects. */
  __ntsc_start(): void {
    this.__ntsc_started = true;
    this.__ntsc_begin_client();
  }

  /**
   * Node's onkeylog: a line of the NSS key log ("LABEL client_random secret\n")
   * as a Buffer, only while someone listens for 'keylog'.
   */
  __ntsc_keylog(label: string, random: string, secret: Bytes): void {
    if (this.listenerCount("keylog") === 0) return;
    this.emit("keylog", __ntsc_buffer_from_byte_string(label + " " + random + " " + keylogHex(secret) + "\n"));
  }

  /** The ClientHello, once _start() was called and the transport is connected (idempotent). */
  __ntsc_begin_client(): void {
    if (this.__ntsc_is_server || this.__ntsc_client !== null || this.__ntsc_secure || this.destroyed) return;
    if (this.connecting) return;
    const protocols = __ntsc_tls_protocols(__ntsc_tls_option(this.__ntsc_options, "ALPNProtocols"));
    try {
      const versions = __ntsc_tls_versions(this.__ntsc_connect_options ?? this.__ntsc_options);
      if (versions.min > versions.max) {
        // OpenSSL tells the server, with the alert protocol_version.
        this.__ntsc_send_records([plaintextAlert(70)]);
        throw __ntsc_tls_openssl_failure("TLS_NO_PROTOCOLS")!;
      }
      this.__ntsc_client = new ClientHandshake(this.__ntsc_sni, protocols, versions);
      this.__ntsc_client.keylog = (label: string, random: string, secret: Bytes): void => { this.__ntsc_keylog(label, random, secret); };
      this.__ntsc_client.identity = (): ClientIdentity | null => __ntsc_tls_client_identity(this.__ntsc_connect_options ?? this.__ntsc_options);
    } catch (error) {
      this.destroy(error);
      return;
    }
    this.__ntsc_flush_handshake();
  }

  /**
   * Server: waits for the ClientHello with the context's certificate and key.
   * Without them the ClientHello is still read, as OpenSSL does, and the
   * handshake then fails. A user SNICallback replaces Node's default one (the
   * server contexts of addContext).
   */
  __ntsc_begin_server(): void {
    const context = this.__ntsc_context;
    if (context === null) return;
    const handshake = new ServerHandshake(context.certificate, context.key, context.protocols);
    handshake.keylog = (label: string, random: string, secret: Bytes): void => { this.__ntsc_keylog(label, random, secret); };
    handshake.versions = __ntsc_tls_versions(context.options);
    handshake.certificateChain = context.chain;
    handshake.clientAuth = __ntsc_tls_client_auth(context.options, this.__ntsc_options);
    handshake.certificateCallback = this.__ntsc_sni_callback !== undefined;
    const alpnCallback = __ntsc_tls_option(context.options, "ALPNCallback");
    if (typeof alpnCallback === "function") {
      const choose = alpnCallback as (arg: { servername: string; protocols: string[] }) => string | undefined;
      handshake.selectProtocol = (serverName: string, offered: string[]): string | undefined => {
        try {
          const chosen = choose({ servername: serverName, protocols: offered });
          if (chosen === undefined || __ntsc_tls_listed(offered, chosen)) return chosen;
          throw __ntsc_tls_type_error("ERR_TLS_ALPN_CALLBACK_INVALID_RESULT",
            "ALPN callback returned a value (" + chosen + ") that did not match any of the client's offered protocols (" + offered.join(", ") + ")");
        } catch (failure) {
          this.__ntsc_alpn_failure = failure instanceof Error ? failure : __ntsc_tls_error("ERR_TLS_ALPN_CALLBACK", "" + failure);
          throw failure;
        }
      };
    }
    if (this.__ntsc_sni_callback === undefined && context.sniContexts.length > 0) {
      // Node's default SNICallback: the last added context whose pattern matches the servername.
      handshake.selectCertificate = (serverName: string): { certificateDer: Bytes; key: CertificateSigner; chain: Bytes[] } | null => {
        let index = context.sniContexts.length - 1;
        while (index >= 0) {
          const entry = context.sniContexts[index]!;
          const chosen = entry.context;
          if (serverName.byteLength > 0 && __ntsc_tls_servername_matches(entry.pattern, serverName) && chosen.certificate !== null && chosen.key !== null) {
            return { certificateDer: chosen.certificate, key: chosen.key, chain: chosen.chain };
          }
          index -= 1;
        }
        return null;
      };
    }
    this.__ntsc_server_hs = handshake;
    this.__ntsc_adopt_addresses();
  }

  /** Node's onerror: an error destroys the socket; before release it surfaces as '_tlsError' (the server's 'tlsClientError'). */
  __ntsc_fail(error: unknown): void {
    this.destroy(error);
  }

  /** Node's _releaseControl: errors from now on are the socket's own 'error'. */
  __ntsc_release(): void {
    if (this.__ntsc_released) return;
    this.__ntsc_released = true;
    this.removeListener("error", this.__ntsc_tls_error_listener);
  }

  __ntsc_end_readable(): void {
    if (this.__ntsc_eof) return;
    this.__ntsc_eof = true;
    // Node's onStreamRead at EOF: push(null), then read(0), so 'end' comes even
    // when nobody reads the socket (and allowHalfOpen false then ends it).
    this.push(null);
    this.read(0);
  }

  /** Copies the transport's addresses once it is connected. */
  __ntsc_adopt_addresses(): void {
    const transport = this.__ntsc_net;
    if (transport === null) return;
    this.remoteAddress = transport.remoteAddress;
    this.remotePort = transport.remotePort;
    this.remoteFamily = transport.remoteFamily;
    this.localAddress = transport.localAddress;
    this.localPort = transport.localPort;
    this.localFamily = transport.localFamily;
  }

  __ntsc_flush_handshake(): void {
    const client = this.__ntsc_client;
    const server = this.__ntsc_server_hs;
    this.__ntsc_send_records(client !== null ? client.takeOutput() : server !== null ? server.takeOutput() : []);
  }

  /** Sends and closes them. */
  __ntsc_send_records(records: Bytes[]): void {
    let index = 0;
    while (index < records.length) {
      const record = records[index]!;
      this.__ntsc_transport.write(__ntsc_buffer_from_byte_string(__ntsc_crypto_text(record)));
      record.close();
      index += 1;
    }
  }

  __ntsc_received(bytes: string): void {
    if (this.destroyed) return;
    this.__ntsc_touch();
    if (!this.__ntsc_secure) {
      const data = __ntsc_crypto_bytes(bytes);
      let finished = false;
      try {
        const client = this.__ntsc_client;
        const server = this.__ntsc_server_hs;
        finished = client !== null ? client.feed(data) : server !== null ? server.feed(data) : false;
      } catch (error) {
        data.close();
        this.__ntsc_handshake_failed(error);
        return;
      }
      data.close();
      this.__ntsc_handshake_progress(finished);
      return;
    }
    this.__ntsc_input += bytes;
    this.__ntsc_open_records();
  }

  /** After the handshake took bytes (or a certificate): its records out, then 'secure' once finished. */
  __ntsc_handshake_progress(finished: boolean): void {
    const server = this.__ntsc_server_hs;
    if (server !== null && server.awaitingCertificate) {
      this.__ntsc_request_certificate(server);
      return;
    }
    // The client's Finished waits for the trust decision (Node never sends it for a rejected chain).
    if (!finished || server !== null) this.__ntsc_flush_handshake();
    if (!finished) return;
    this.__ntsc_handshake_done();
  }

  /**
   * Node's loadSNI: the SNICallback gets the client's servername and answers
   * (err, context); the handshake waits for it. A second answer is
   * ERR_MULTIPLE_CALLBACK, an error destroys the socket, no context keeps the
   * default certificate.
   */
  __ntsc_request_certificate(server: ServerHandshake): void {
    if (this.__ntsc_sni_requested) return;
    this.__ntsc_sni_requested = true;
    const callback = this.__ntsc_sni_callback as (servername: string, done: (error: unknown, context?: unknown) => void) => void;
    let answered = false;
    callback(server.serverName, (error: unknown, context?: unknown): void => {
      if (answered) {
        this.destroy(__ntsc_tls_error("ERR_MULTIPLE_CALLBACK", "Callback called multiple times"));
        return;
      }
      answered = true;
      if (error) {
        this.destroy(error);
        return;
      }
      if (this.destroyed || this.__ntsc_server_hs !== server) {
        this.destroy(__ntsc_tls_error("ERR_SOCKET_CLOSED", "Socket is closed"));
        return;
      }
      let chosen: { certificateDer: Bytes; key: CertificateSigner; chain: Bytes[] } | null = null;
      if (context) {
        // Node: context.context || context.
        const made = __ntsc_tls_option(context, "context");
        let picked: __ntsc_tls_ServerContext | null = null;
        try {
          picked = new __ntsc_tls_ServerContext(made !== undefined && made !== null ? made : context, this.__ntsc_context!.protocols);
        } catch (failure) {
          this.destroy(failure);
          return;
        }
        this.__ntsc_sni_context = picked;
        if (picked.certificate !== null && picked.key !== null) chosen = { certificateDer: picked.certificate, key: picked.key, chain: picked.chain };
      }
      let finished = false;
      try {
        finished = server.resumeCertificate(chosen);
      } catch (failure) {
        this.__ntsc_handshake_failed(failure);
        return;
      }
      this.__ntsc_handshake_progress(finished);
    });
  }

  __ntsc_handshake_failed(error: unknown): void {
    // What the handshake still has to send (a fatal alert) goes out first.
    if (!this.destroyed) this.__ntsc_flush_handshake();
    // A failure that already is a ts-native error with its own code (a client key this engine cannot sign with).
    const ownCode = error instanceof Error ? __ntsc_tls_option(error, "code") : undefined;
    if (error instanceof Error && typeof ownCode === "string" && ownCode.startsWith("ERR_TLS_CLIENT_CERT")) {
      this.__ntsc_fail(error);
      return;
    }
    if (this.__ntsc_alpn_failure !== null) {
      this.__ntsc_fail(this.__ntsc_alpn_failure);
      return;
    }
    const message = error instanceof Error ? error.message : "" + error;
    const openssl = __ntsc_tls_openssl_failure(message);
    this.__ntsc_fail(openssl !== null ? openssl : __ntsc_tls_error("ERR_SSL_" + message, "TLS handshake failed: " + message));
  }

  __ntsc_handshake_done(): void {
    let residual = "";
    let finishedRecords: Bytes[] = [];
    let rejectedClient = false;
    const client = this.__ntsc_client;
    const server = this.__ntsc_server_hs;
    if (client !== null) {
      finishedRecords = client.takeOutput();
      this.__ntsc_read_traffic = client.appServer;
      this.__ntsc_write_traffic = client.appClient;
      this.__ntsc_exporter = client.exporterSecret;
      this.__ntsc_suite = client.suite;
      this.__ntsc_group = client.group;
      client.appServer = null;
      client.appClient = null;
      client.exporterSecret = null;
      this.alpnProtocol = client.alpn.byteLength > 0 ? client.alpn : false;
      this.servername = this.__ntsc_sni.byteLength > 0 ? this.__ntsc_sni : false;
      if (client.residual !== null) residual = __ntsc_crypto_text(client.residual);
      this.__ntsc_peer_chain = client.chain.der;
      client.chain.der = [];
      client.close();
      this.__ntsc_client = null;
    } else if (server !== null) {
      this.__ntsc_read_traffic = server.appClient;
      this.__ntsc_write_traffic = server.appServer;
      this.__ntsc_exporter = server.exporterSecret;
      this.__ntsc_suite = server.suite;
      server.appClient = null;
      server.appServer = null;
      server.exporterSecret = null;
      this.alpnProtocol = server.alpn.byteLength > 0 ? server.alpn : false;
      this.servername = server.serverName.byteLength > 0 ? server.serverName : false;
      // Security invariant: `authorized` becomes true only from the engine's `clientAuthenticated`, which is set once
      // the client's chain verified AND its CertificateVerify signature held (server-client-auth.ts). Anything else
      // (no certificate, a chain that failed with rejectUnauthorized false) is unauthorized with the verify code.
      if (server.clientAuth !== null) {
        this.__ntsc_peer_chain = server.clientChain;
        server.clientChain = [];
        this.authorized = server.clientAuthenticated;
        this.authorizationError = server.clientAuthenticated ? null : server.clientVerifyError;
        rejectedClient = !server.clientAuthenticated && server.clientAuth.reject;
      }
      if (server.residual !== null) residual = __ntsc_crypto_text(server.residual);
      server.close();
      this.__ntsc_server_hs = null;
    }
    // Node's onServerSocketSecure: with rejectUnauthorized a client that is not authorized is destroyed (no error,
    // so the server reports 'socket hang up' as tlsClientError) and never reaches 'secureConnection'.
    if (rejectedClient) {
      this.destroy();
      return;
    }
    this.__ntsc_secure = true;
    if (this.__ntsc_read_traffic !== null) this.__ntsc_version = this.__ntsc_read_traffic.version;
    const connectOptions = this.__ntsc_connect_options;
    // OpenSSL's verification runs inside the handshake: with rejectUnauthorized a
    // chain it cannot verify aborts before the client's Finished goes out.
    let chainError: Error | undefined = undefined;
    if (connectOptions !== null) {
      const anchors = __ntsc_tls_anchors(connectOptions, __ntsc_tls_chain_issuers(this.__ntsc_peer_chain));
      const code = chainVerdict(this.__ntsc_peer_chain, anchors, Date.now(), "server");
      let anchor = 0;
      while (anchor < anchors.length) {
        anchors[anchor]!.close();
        anchor += 1;
      }
      if (code.byteLength > 0) chainError = __ntsc_tls_verify_error(code);
      if (chainError !== undefined && connectOptions["rejectUnauthorized"] !== false) {
        let at = 0;
        while (at < finishedRecords.length) {
          finishedRecords[at]!.close();
          at += 1;
        }
        this.authorized = false;
        this.authorizationError = __ntsc_tls_code_of(chainError);
        this.destroy(chainError);
        return;
      }
    }
    let at = 0;
    while (at < finishedRecords.length) {
      this.__ntsc_transport.write(__ntsc_buffer_from_byte_string(__ntsc_crypto_text(finishedRecords[at]!)));
      finishedRecords[at]!.close();
      at += 1;
    }
    // Invariant: a client writes no application byte before the peer is accepted
    // (chain, checkServerIdentity, rejectUnauthorized: Node's onConnectSecure). Writes made
    // before the handshake wait in __ntsc_pending: the client flushes them only after
    // __ntsc_judge_peer accepts the peer, a rejected peer discards them. A server has
    // nothing to judge and flushes them first, as before.
    if (connectOptions === null) this.__ntsc_flush_pending();
    // Node's _finishInit: 'secure' on both sides.
    this._secureEstablished = true;
    // Invariant: a server socket is no longer "secureConnecting" once its handshake is done, before
    // 'secure'/'secureConnection' (Node); a client clears it later, in onConnectSecure ('secureConnect').
    if (this.__ntsc_is_server) this.secureConnecting = false;
    if (this.__ntsc_is_server) this.__ntsc_send_session_tickets();
    this.emit("secure");
    if (this.destroyed) return;
    // Node's onConnectSecure (tls.connect only): the chain's verdict, then the
    // server's identity, then rejectUnauthorized; 'secureConnect' when kept.
    if (connectOptions !== null) {
      if (!this.__ntsc_judge_peer(connectOptions, chainError)) {
        this.__ntsc_pending = [];
        return;
      }
      this.__ntsc_flush_pending();
    }
    if (connectOptions !== null) {
      this.secureConnecting = false;
      this.emit("secureConnect");
      this.__ntsc_verified = true;
      const session = this.__ntsc_pending_session;
      this.__ntsc_pending_session = null;
      if (session !== null) this.emit("session", session);
    }
    if (residual.byteLength > 0 && !this.destroyed) {
      this.__ntsc_input += residual;
      this.__ntsc_open_records();
    }
  }

  /** Writes made before the handshake finished go out now, in order. */
  __ntsc_flush_pending(): void {
    const pending = this.__ntsc_pending;
    this.__ntsc_pending = [];
    let index = 0;
    while (index < pending.length) {
      this.__ntsc_seal_and_send(pending[index]!.bytes, pending[index]!.callback);
      index += 1;
    }
  }

  /** Node's onConnectSecure after the handshake: false when the socket was destroyed. */
  __ntsc_judge_peer(options: Record<string, unknown>, chainError: Error | undefined): boolean {
    let failure: unknown = chainError;
    if (failure === undefined) {
      const servername = options["servername"];
      const host = options["host"];
      const hostname = typeof servername === "string" && servername.byteLength > 0 ? servername : typeof host === "string" && host.byteLength > 0 ? host : "localhost";
      const check = options["checkServerIdentity"];
      const cert = this.getPeerCertificate(true);
      if (typeof check === "function") failure = (check as (host: string, cert: unknown) => unknown)(hostname, cert);
      else failure = __ntsc_tls_checkServerIdentity(hostname, cert);
    }
    if (!failure) {
      this.authorized = true;
      return true;
    }
    this.authorized = false;
    this.authorizationError = __ntsc_tls_code_of(failure);
    if (options["rejectUnauthorized"] !== false) {
      this.destroy(failure);
      return false;
    }
    return true;
  }

  /** Node's server sends tickets after the client's Finished (OpenSSL: two in TLS 1.3); resumption is not offered here. */
  __ntsc_send_session_tickets(): void {
    if (this.__ntsc_version !== TLS13) return;
    let index = 0;
    while (index < 2) {
      const ticket = randomBytes(32);
      const ageAdd = randomBytes(4);
      // NewSessionTicket: lifetime (300 s, Node's sessionTimeout), age_add, nonce, ticket, no extensions.
      const body = __ntsc_tls_byte_string([0, 0, 1, 44]) + __ntsc_crypto_text(ageAdd) +
        __ntsc_tls_byte(1) + __ntsc_tls_byte(index) + __ntsc_tls_byte(0) + __ntsc_tls_byte(32) + __ntsc_crypto_text(ticket) +
        __ntsc_tls_byte_string([0, 0]);
      ticket.close();
      ageAdd.close();
      const message = __ntsc_tls_byte(4) + __ntsc_tls_byte(0) + __ntsc_tls_byte(body.byteLength >>> 8) + __ntsc_tls_byte(body.byteLength & 255) + body;
      this.__ntsc_seal_and_send_type(22, message, null);
      index += 1;
    }
  }

  __ntsc_open_records(): void {
    while (this.__ntsc_input.byteLength >= 5 && !this.destroyed) {
      const length = this.__ntsc_input.byteAt(3) * 256 + this.__ntsc_input.byteAt(4);
      if (length > TLS13_CIPHERTEXT_LIMIT) {
        this.destroy(__ntsc_tls_error("ERR_SSL_RECORD_OVERFLOW", "record overflow"));
        return;
      }
      if (this.__ntsc_input.byteLength < length + 5) return;
      const wire = this.__ntsc_input.byteSlice(0, length + 5);
      this.__ntsc_input = this.__ntsc_input.byteSlice(length + 5);
      const traffic = this.__ntsc_read_traffic;
      if (traffic === null) return;
      // In TLS 1.3 a ChangeCipherSpec may still arrive (middlebox compatibility): ignored.
      if (wire.byteAt(0) === 20 && traffic.version === TLS13) continue;
      const record = __ntsc_crypto_bytes(wire);
      let type = 0;
      let content = "";
      try {
        const plaintext = traffic.open(record);
        type = plaintext.type;
        content = __ntsc_crypto_text(plaintext.content);
        wipe(plaintext.content);
      } catch (error) {
        record.close();
        this.destroy(__ntsc_tls_error("ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC", "decryption failed or bad record mac"));
        return;
      }
      record.close();
      if (type === 23) {
        this.bytesRead += content.byteLength;
        if (!this.push(__ntsc_buffer_from_byte_string(content))) this.__ntsc_transport.pause();
      } else if (type === 21) {
        // close_notify ends the stream; a known fatal alert is OpenSSL's error; others are passed over.
        if (content.byteLength === 2 && content.byteAt(1) === 0) this.__ntsc_end_readable();
        else {
          const alert = __ntsc_tls_alert_error(content.byteLength === 2 ? content.byteAt(1) : -1);
          if (alert !== null || content.byteLength !== 2) {
            this.destroy(alert !== null ? alert : __ntsc_tls_openssl_failure("TLS13_RECORD_ALERT_LENGTH")!);
            return;
          }
        }
      } else if (type === 22) {
        if (traffic instanceof Tls13Traffic) this.__ntsc_post_handshake(content, traffic);
        else this.__ntsc_refuse_renegotiation(content);
      } else {
        this.destroy(__ntsc_tls_openssl_failure("TLS13_RECORD_UNEXPECTED")!);
        return;
      }
    }
  }

  /**
   * NewSessionTicket becomes 'session' (after 'secureConnect', as Node's
   * kPendingSession; the bytes are opaque, resumption is not offered here).
   * KeyUpdate moves to the next read key.
   */
  __ntsc_post_handshake(content: string, current: Tls13Traffic): void {
    if (content.byteLength >= 4 && content.byteAt(0) === 4 && !this.__ntsc_is_server) {
      const session = __ntsc_buffer_from_byte_string(content);
      this.__ntsc_last_session = session;
      if (this.__ntsc_verified || this.__ntsc_connect_options === null) this.emit("session", session);
      else this.__ntsc_pending_session = session;
      return;
    }
    if (content.byteLength > 0 && content.byteAt(0) === 24) {
      // A KeyUpdate precedes a key change, so it must end its record (RFC 8446 §5.1).
      if (content.byteLength !== 5 || content.byteAt(1) !== 0 || content.byteAt(2) !== 0 ||
        content.byteAt(3) !== 1 || content.byteAt(4) > 1) {
        this.destroy(__ntsc_tls_error("ERR_SSL_BAD_KEY_UPDATE", "bad key update"));
        return;
      }
      this.__ntsc_read_traffic = nextApplicationTraffic(current);
      current.close();
      if (content.byteAt(4) === 1) {
        const write = this.__ntsc_write_traffic;
        if (write instanceof Tls13Traffic) this.__ntsc_transport.write(__ntsc_buffer_from_byte_string(this.__ntsc_update_write_key(write)));
      }
    }
  }

  /**
   * TLS 1.2: a peer that asks for another handshake (a server's HelloRequest, a client's ClientHello) hears no_renegotiation, a
   * warning, and goes on or leaves (RFC 5746 section 4.5). One that insists is Node's ERR_TLS_SESSION_ATTACK.
   */
  __ntsc_refuse_renegotiation(content: string): void {
    if (content.byteLength < 4 || content.byteAt(0) !== (this.__ntsc_is_server ? 1 : 0)) {
      this.destroy(__ntsc_tls_openssl_failure("TLS13_RECORD_UNEXPECTED")!);
      return;
    }
    this.__ntsc_renegotiations += 1;
    if (this.__ntsc_renegotiations > __ntsc_tls_CLIENT_RENEG_LIMIT) {
      this.destroy(__ntsc_tls_error("ERR_TLS_SESSION_ATTACK", "TLS session renegotiation attack detected"));
      return;
    }
    this.__ntsc_seal_and_send_type(21, __ntsc_tls_byte_string([1, 100]), null);
  }

  /** Seals a KeyUpdate under the current write key, moves to the next one and returns the sealed record. */
  __ntsc_update_write_key(current: Tls13Traffic): string {
    const message = __ntsc_crypto_bytes(__ntsc_tls_byte_string([24, 0, 0, 1, 0]));
    const sealed = current.seal(22, message);
    message.close();
    const wire = __ntsc_crypto_text(sealed);
    sealed.close();
    this.__ntsc_write_traffic = nextApplicationTraffic(current);
    current.close();
    return wire;
  }

  __ntsc_seal_and_send_type(type: number, bytes: string, callback: ((error?: unknown) => void) | null): void {
    let traffic = this.__ntsc_write_traffic;
    if (traffic === null) {
      if (callback !== null) callback(__ntsc_tls_error("ERR_SSL_NO_KEYS", "TLS write without keys"));
      return;
    }
    let wire = "";
    let at = 0;
    do {
      if (type === 23 && traffic instanceof Tls13Traffic && traffic.sequence >= TLS13_KEY_UPDATE_AFTER_RECORDS) {
        wire += this.__ntsc_update_write_key(traffic);
        traffic = this.__ntsc_write_traffic!;
      }
      const piece = bytes.byteSlice(at, at + __NTSC_TLS_RECORD_PLAINTEXT);
      const content = __ntsc_crypto_bytes(piece);
      const sealed = traffic.seal(type, content);
      wipe(content);
      wire += __ntsc_crypto_text(sealed);
      sealed.close();
      at += __NTSC_TLS_RECORD_PLAINTEXT;
    } while (at < bytes.byteLength);
    if (callback === null) {
      this.__ntsc_transport.write(__ntsc_buffer_from_byte_string(wire));
      return;
    }
    // Node's TLSWrap::EncOut: a write the transport finished at once still
    // completes asynchronously, from setImmediate (the check phase, after the
    // poll), so a writer looping on 'drain' cannot starve the readers.
    let synchronous = true;
    this.__ntsc_transport.write(__ntsc_buffer_from_byte_string(wire), (error?: unknown): void => {
      if (synchronous) __ntsc_process_set_immediate((): void => { callback(error); }, []);
      else callback(error);
    });
    synchronous = false;
  }

  __ntsc_seal_and_send(bytes: string, callback: (error?: unknown) => void): void {
    this.__ntsc_seal_and_send_type(23, bytes, callback);
  }

  _write(chunk: unknown, encoding: string, callback: (error?: unknown) => void): void {
    const bytes: string = typeof chunk === "string"
      ? __ntsc_buffer_encode_byte_string(chunk, encoding === "buffer" ? undefined : encoding)
      : __ntsc_buffer_byte_string(chunk as Uint8Array);
    this.__ntsc_touch();
    if (!this.__ntsc_secure) {
      __ntsc_array_push_native(this.__ntsc_pending, { bytes, callback });
      return;
    }
    this.__ntsc_bytes_dispatched += bytes.byteLength;
    this.__ntsc_seal_and_send(bytes, callback);
  }

  _read(_size: number): void {
    this.__ntsc_transport.resume();
  }

  _final(callback: (error?: unknown) => void): void {
    if (this.__ntsc_secure && this.__ntsc_write_traffic !== null) this.__ntsc_seal_and_send_type(21, __ntsc_tls_byte_string([1, 0]), null);
    this.__ntsc_transport.end();
    callback();
  }

  _destroy(error: unknown, callback: (error?: unknown) => void): void {
    if (this.__ntsc_client !== null) { this.__ntsc_client.close(); this.__ntsc_client = null; }
    if (this.__ntsc_server_hs !== null) { this.__ntsc_server_hs.close(); this.__ntsc_server_hs = null; }
    if (this.__ntsc_read_traffic !== null) { this.__ntsc_read_traffic.close(); this.__ntsc_read_traffic = null; }
    if (this.__ntsc_write_traffic !== null) { this.__ntsc_write_traffic.close(); this.__ntsc_write_traffic = null; }
    if (this.__ntsc_exporter !== null) { wipe(this.__ntsc_exporter); this.__ntsc_exporter = null; }
    let index = 0;
    while (index < this.__ntsc_peer_chain.length) {
      this.__ntsc_peer_chain[index]!.close();
      index += 1;
    }
    this.__ntsc_peer_chain = [];
    this.__ntsc_clear_timer();
    const failed = error !== undefined && error !== null;
    // Node's net _destroy: the HTTP client reads _hadError in its 'close' handler to tell
    // a socket that already failed from a plain hang up.
    if (failed) this._hadError = true;
    callback(failed ? error : undefined);
    // 'close' follows the transport's, as the TLS wrap's does in Node, and always after
    // this socket's own 'error' (hadError true): when the transport failed first (a lookup
    // error) its 'close' is already queued ahead of the error tick callback() just queued,
    // so the emit takes one more tick.
    if (this.__ntsc_transport_closed) __ntsc_process_queue_tick((): void => { this.emit("close", failed); }, []);
    else {
      this.__ntsc_transport.once("close", (): void => {
        __ntsc_process_queue_tick((): void => { this.emit("close", failed); }, []);
      });
      this.__ntsc_transport.destroy();
    }
  }

  /** Node: a RST on the TCP transport. */
  resetAndDestroy(): this {
    if (this.__ntsc_net !== null) this.__ntsc_net.resetAndDestroy();
    this.destroy();
    return this;
  }

  ref(): this {
    if (this.__ntsc_net !== null) this.__ntsc_net.ref();
    return this;
  }

  unref(): this {
    if (this.__ntsc_net !== null) this.__ntsc_net.unref();
    return this;
  }

  address(): { address: string; family: string; port: number } | Record<string, never> {
    return this.__ntsc_net !== null ? this.__ntsc_net.address() : {};
  }

  /**
   * Node's getPeerCertificate: `{}` without a peer. With `detailed`, each
   * object's issuerCertificate is the presented certificate that issued it,
   * then the trust anchor that did, and a self-signed last one points at
   * itself (crypto_common.cc GetPeerCert: AddIssuerChainToObject,
   * GetLastIssuedCert).
   */
  getPeerCertificate(detailed?: boolean): Record<string, unknown> {
    const chain = this.__ntsc_peer_chain;
    if (chain.length === 0) return {};
    const leaf = __ntsc_x509_legacy_object(chain[0]!);
    if (detailed !== true) return leaf;
    const pending: Bytes[] = [];
    let index = 1;
    while (index < chain.length) {
      __ntsc_array_push_native(pending, chain[index]!);
      index += 1;
    }
    let current = leaf;
    let currentDer = chain[0]!;
    let found = true;
    while (found) {
      found = false;
      index = 0;
      while (index < pending.length && !found) {
        const candidate = pending[index]!;
        if (candidate !== currentDer && __ntsc_x509_issued_by(currentDer, candidate)) {
          const issuer = __ntsc_x509_legacy_object(candidate);
          current["issuerCertificate"] = issuer;
          current = issuer;
          currentDer = candidate;
          pending[index] = pending[pending.length - 1]!;
          pending.pop();
          found = !__ntsc_x509_self_issued(currentDer);
        } else index += 1;
      }
    }
    // The trust store completes the chain (the anchors this connection trusts).
    const anchors = __ntsc_tls_anchors(this.__ntsc_connect_options ?? (this.__ntsc_context !== null ? this.__ntsc_context.options : {}), [__ntsc_x509_issuer_name(currentDer)]);
    let depth = 0;
    while (!__ntsc_x509_self_issued(currentDer) && depth < 10) {
      let issuerDer: Bytes | null = null;
      index = 0;
      while (index < anchors.length && issuerDer === null) {
        if (__ntsc_x509_issued_by(currentDer, anchors[index]!)) issuerDer = anchors[index]!;
        index += 1;
      }
      if (issuerDer === null) break;
      const issuer = __ntsc_x509_legacy_object(issuerDer);
      current["issuerCertificate"] = issuer;
      current = issuer;
      currentDer = issuerDer;
      depth += 1;
    }
    if (__ntsc_x509_self_issued(currentDer)) current["issuerCertificate"] = current;
    index = 0;
    while (index < anchors.length) {
      anchors[index]!.close();
      index += 1;
    }
    return leaf;
  }

  getProtocol(): string | null {
    if (!this.__ntsc_secure) return null;
    return this.__ntsc_version === TLS12 ? "TLSv1.2" : "TLSv1.3";
  }

  getCipher(): { name: string; standardName: string; version: string } {
    if (this.__ntsc_version === TLS12) {
      const kind = this.__ntsc_suite === ECDHE_RSA_AES128_GCM ? "RSA" : "ECDSA";
      return { name: "ECDHE-" + kind + "-AES128-GCM-SHA256", standardName: "TLS_ECDHE_" + kind + "_WITH_AES_128_GCM_SHA256", version: "TLSv1.2" };
    }
    return { name: "TLS_AES_128_GCM_SHA256", standardName: "TLS_AES_128_GCM_SHA256", version: "TLSv1.3" };
  }

  isSessionReused(): boolean {
    return false;
  }

  /** The last ticket received (Node's getSession); undefined before one. */
  getSession(): unknown {
    return this.__ntsc_last_session;
  }

  getTLSTicket(): unknown {
    return undefined;
  }

  /** The group of the key exchange, as Node reports it; {} on a server socket, as in Node. */
  getEphemeralKeyInfo(): Record<string, unknown> | null {
    if (this.__ntsc_is_server) return {};
    if (!this._secureEstablished) return null;
    if (this.__ntsc_group !== GROUP_X25519) return { type: "ECDH", name: "prime256v1", size: 256 };
    return { type: "ECDH", name: "X25519", size: 253 };
  }

  /** There is no renegotiation to disable: TLS 1.3 has none, and in TLS 1.2 it is always refused. */
  disableRenegotiation(): void {}

  /**
   * Node's renegotiate(options, callback): TLS 1.3 has none, so the handle's
   * renegotiate fails as OpenSSL's does ('wrong ssl version'): false, and the
   * error to the callback on the next tick. In TLS 1.2 this end never
   * renegotiates, and says so ('no renegotiation').
   */
  renegotiate(options: unknown, callback?: unknown): boolean | undefined {
    if (options === null || typeof options !== "object" || Array.isArray(options)) {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"options\" argument must be of type object. Received " + __ntsc_errors_received(options));
    }
    if (callback !== undefined && typeof callback !== "function") {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"callback\" argument must be of type function. Received " + __ntsc_errors_received(callback));
    }
    if (this.destroyed) return undefined;
    const error = this.__ntsc_version === TLS12
      ? __ntsc_tls_openssl_error("ERR_SSL_NO_RENEGOTIATION", "0A000153", "SSL routines", "no renegotiation")
      : __ntsc_tls_openssl_error("ERR_SSL_WRONG_SSL_VERSION", "0A00010A", "SSL routines", "wrong ssl version");
    if (callback !== undefined) __ntsc_process_queue_tick(callback as (...args: unknown[]) => void, [error]);
    return false;
  }

  /**
   * Node's exportKeyingMaterial(length, label, context?): RFC 8446's
   * TLS-Exporter over this connection's exporter_master_secret, or in TLS 1.2 RFC 5705's over its master secret.
   */
  exportKeyingMaterial(length: unknown, label: unknown, context?: unknown): unknown {
    if (typeof length !== "number") {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"length\" argument must be of type number. Received " + __ntsc_errors_received(length));
    }
    if (Math.floor(length) !== length) {
      throw __ntsc_tls_range_error("ERR_OUT_OF_RANGE", "The value of \"length\" is out of range. It must be an integer. Received " + length);
    }
    if (length < 1 || length > 4294967295) {
      throw __ntsc_tls_range_error("ERR_OUT_OF_RANGE", "The value of \"length\" is out of range. It must be >= 1 && <= 4294967295. Received " + length);
    }
    if (typeof label !== "string") {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"label\" argument must be of type string. Received " + __ntsc_errors_received(label));
    }
    if (context !== undefined && !(context instanceof Uint8Array)) {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"context\" argument must be an instance of Buffer, TypedArray, or DataView. Received " + __ntsc_errors_received(context));
    }
    if (!this._secureEstablished || this.__ntsc_exporter === null) {
      throw __ntsc_tls_error("ERR_TLS_INVALID_STATE", "TLS socket connection must be securely established");
    }
    const contextBytes = context === undefined ? null : __ntsc_crypto_bytes(__ntsc_buffer_byte_string(context as Uint8Array));
    try {
      const material = this.__ntsc_version === TLS12
        ? __ntsc_tls12_export_material(this.__ntsc_exporter, label, contextBytes, length)
        : __ntsc_tls_export_keying_material(this.__ntsc_exporter, label, contextBytes, length);
      try { return __ntsc_buffer_from_byte_string(__ntsc_crypto_text(material)); }
      finally { wipe(material); }
    } finally {
      if (contextBytes !== null) contextBytes.close();
    }
  }

  /** Node's getCertificate: this end's certificate ({} without one), null before there is a handle. */
  getCertificate(): Record<string, unknown> | null {
    const context = this.__ntsc_context;
    if (this.__ntsc_is_server && context !== null && context.certificate !== null) return __ntsc_x509_legacy_object(context.certificate);
    return {};
  }
  /** Node's getX509Certificate: this end's certificate as an X509Certificate, undefined without one. */
  getX509Certificate(): __ntsc_crypto_X509Certificate | undefined {
    const context = this.__ntsc_context;
    if (this.__ntsc_is_server && context !== null && context.certificate !== null) return __ntsc_x509_certificate_of_der(context.certificate, undefined);
    return undefined;
  }
  /** Node's getPeerX509Certificate: the peer's certificate; issuerCertificate is the next one it presented (X509Certificate::GetPeerCert). */
  getPeerX509Certificate(): __ntsc_crypto_X509Certificate | undefined {
    const chain = this.__ntsc_peer_chain;
    if (chain.length === 0) return undefined;
    let issuer: __ntsc_crypto_X509Certificate | undefined = undefined;
    let index = chain.length - 1;
    while (index >= 0) {
      issuer = __ntsc_x509_certificate_of_der(chain[index]!, issuer);
      index -= 1;
    }
    return issuer;
  }
}

// --- Server ---------------------------------------------------------------------------------

/**
 * A server's certificate, key and ALPN list, and the wrap of each accepted TCP
 * socket: 'secureConnection' once the handshake is done, 'tlsClientError'
 * before (Node's tls.Server; native:https serves HTTP over the same wrap).
 */
class __ntsc_tls_ServerContext {
  certificate: Bytes | null;
  /** The certificates after the leaf in `cert` (sent with it). */
  chain: Bytes[];
  /** Node's server._contexts: [servername pattern, context], the last added tried first. */
  sniContexts: { pattern: string; context: __ntsc_tls_ServerContext }[];
  key: CertificateSigner | null;
  protocols: string[];
  options: unknown;
  /** Node's session ticket keys (48 bytes, random): kept and given back; tickets are not resumed here. */
  ticketKeys: unknown;

  /** `material`: what the options' secure context loaded (Node's createSecureContext), else loaded here. */
  constructor(options: unknown, protocols: unknown, material?: __NtscTlsMaterial) {
    this.options = options;
    const loaded = material !== undefined ? material : __ntsc_tls_secure_context(options);
    const certificates = loaded.certificates;
    this.certificate = certificates.length > 0 ? certificates[0]! : null;
    this.chain = [];
    this.sniContexts = [];
    let index = 1;
    while (index < certificates.length) {
      __ntsc_array_push_native(this.chain, certificates[index]!);
      index += 1;
    }
    this.key = loaded.key;
    this.protocols = __ntsc_tls_protocols(protocols);
    const random = randomBytes(48);
    try { this.ticketKeys = __ntsc_buffer_from_byte_string(__ntsc_crypto_text(random)); }
    finally { random.close(); }
  }

  wrap(server: EventEmitter, raw: __ntsc_net_Socket): void {
    // pauseOnConnect: the TLS socket starts paused; its TCP transport still flows for the handshake.
    const pausedOnConnect = raw.isPaused();
    const socket = new __ntsc_tls_TLSSocket(raw, { isServer: true }, this);
    // Node's tlsConnectionListener: the server's 'keylog' (line, socket) when it listens.
    if (server.listenerCount("keylog") > 0) {
      socket.on("keylog", (line: unknown): void => { server.emit("keylog", line, socket); });
    }
    if (pausedOnConnect) {
      socket.pause();
      raw.resume();
    }
    // Node's tlsConnectionListener: until control is released, one error (or a
    // close without one, as 'socket hang up') becomes the server's
    // 'tlsClientError'; the 'error' listener stays, so a server socket's error
    // is never uncaught.
    let emitted = false;
    const report = (error: unknown): void => {
      if (socket.__ntsc_released || emitted) return;
      emitted = true;
      server.emit("tlsClientError", error, socket);
    };
    socket.on("_tlsError", report);
    socket.on("error", report);
    socket.on("close", (hadError: unknown): void => {
      if (hadError === true) return;
      report(__ntsc_tls_error("ECONNRESET", "socket hang up"));
    });
    socket.on("secure", (): void => {
      socket.__ntsc_release();
      server.emit("secureConnection", socket);
    });
    socket.__ntsc_begin_server();
  }
}

/**
 * Node's Server.setSecureContext: the options it hands to createSecureContext
 * (falsy settings left out, honorCipherOrder on unless given).
 */
function __ntsc_tls_server_context_options(options: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const copied = ["pfx", "key", "passphrase", "cert", "clientCertEngine", "ca", "minVersion", "maxVersion",
    "secureProtocol", "crl", "ciphers", "dhparam", "secureOptions", "sessionIdContext", "sessionTimeout", "ticketKeys"];
  let index = 0;
  while (index < copied.length) {
    const value = __ntsc_tls_option(options, copied[index]!);
    if (value) __ntsc_tls_set(out, copied[index]!, value);
    index += 1;
  }
  __ntsc_tls_set(out, "sigalgs", __ntsc_tls_option(options, "sigalgs"));
  __ntsc_tls_set(out, "ecdhCurve", __ntsc_tls_option(options, "ecdhCurve"));
  const honorCipherOrder = __ntsc_tls_option(options, "honorCipherOrder");
  __ntsc_tls_set(out, "honorCipherOrder", honorCipherOrder !== undefined ? !!honorCipherOrder : true);
  __ntsc_tls_set(out, "privateKeyIdentifier", __ntsc_tls_option(options, "privateKeyIdentifier"));
  __ntsc_tls_set(out, "privateKeyEngine", __ntsc_tls_option(options, "privateKeyEngine"));
  return out;
}

class __ntsc_tls_Server extends __ntsc_net_Server {
  __ntsc_context: __ntsc_tls_ServerContext;

  constructor(options: unknown, listener?: __NtscTlsListener) {
    // Node's Server(options, listener): a function is the listener; anything else must be an object (or nothing).
    if (options !== undefined && options !== null && typeof options !== "object" && typeof options !== "function") {
      throw __ntsc_errors_invalid_arg_type("options", "of type object", options);
    }
    // Node's Server(options, listener): its own checks before net.Server's.
    const handshakeTimeout = __ntsc_tls_option(options, "handshakeTimeout");
    if (handshakeTimeout && typeof handshakeTimeout !== "number") throw __ntsc_errors_invalid_arg_type("options.handshakeTimeout", "of type number", handshakeTimeout);
    const sniCallback = __ntsc_tls_option(options, "SNICallback");
    if (sniCallback && typeof sniCallback !== "function") throw __ntsc_errors_invalid_arg_type("options.SNICallback", "of type function", sniCallback);
    // Node's Server[kSetOptions]: the callback replaces ALPNProtocols, so both together are ambiguous.
    const alpnCallback = __ntsc_tls_option(options, "ALPNCallback");
    if (alpnCallback) {
      if (typeof alpnCallback !== "function") throw __ntsc_errors_invalid_arg_type("option.ALPNCallback", "of type function", alpnCallback);
      if (__ntsc_tls_option(options, "ALPNProtocols")) {
        throw __ntsc_tls_type_error("ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS", "The ALPNCallback and ALPNProtocols TLS options are mutually exclusive");
      }
    }
    const pskCallback = __ntsc_tls_option(options, "pskCallback");
    if (pskCallback && typeof pskCallback !== "function") throw __ntsc_errors_invalid_arg_type("options.pskCallback", "of type function", pskCallback);
    const pskIdentityHint = __ntsc_tls_option(options, "pskIdentityHint");
    if (pskIdentityHint && typeof pskIdentityHint !== "string") throw __ntsc_errors_invalid_arg_type("options.pskIdentityHint", "of type string", pskIdentityHint);
    // Node: net.Server.call(this, options, ...) — allowHalfOpen and pauseOnConnect.
    super(options !== null && options !== undefined && typeof options === "object" ? options : undefined);
    const material = __ntsc_tls_secure_context(__ntsc_tls_server_context_options(options));
    this.__ntsc_context = new __ntsc_tls_ServerContext(options, __ntsc_tls_option(options, "ALPNProtocols"), material);
    if (listener !== undefined) this.on("secureConnection", listener);
    this.on("connection", (raw: unknown): void => { this.__ntsc_context.wrap(this, raw as __ntsc_net_Socket); });
  }

  getTicketKeys(): unknown {
    return this.__ntsc_context.ticketKeys;
  }

  /**
   * Node's addContext(servername, context): a client whose SNI matches the
   * pattern (`*` is any run of characters without a dot) gets that
   * context's certificate; the last added match wins.
   */
  addContext(servername: unknown, context: unknown): void {
    if (!servername) {
      throw __ntsc_tls_error("ERR_TLS_REQUIRED_SERVER_NAME", "\"servername\" is required parameter for Server.addContext");
    }
    // A SecureContext (createSecureContext's) keeps the options it was made from.
    const made = __ntsc_tls_option(context, "context");
    const options = made !== undefined && made !== null ? made : context;
    __ntsc_array_push_native(this.__ntsc_context.sniContexts, {
      pattern: "" + servername,
      context: new __ntsc_tls_ServerContext(options, this.__ntsc_context.protocols),
    });
  }

  /** Node's setTicketKeys(keys): a Buffer, TypedArray or DataView of 48 bytes. */
  setTicketKeys(keys: unknown): void {
    if (!(keys instanceof Uint8Array) && !(keys instanceof DataView)) {
      throw __ntsc_tls_type_error("ERR_INVALID_ARG_TYPE", "The \"buffer\" argument must be an instance of Buffer, TypedArray, or DataView. Received " + __ntsc_errors_received(keys));
    }
    if (keys.byteLength !== 48) {
      // Node's internal assert(), ERR_INTERNAL_ASSERTION.
      throw __ntsc_tls_error("ERR_INTERNAL_ASSERTION", "Session ticket keys must be a 48-byte buffer\n" +
        "This is caused by either a bug in Node.js or incorrect usage of Node.js internals.\n" +
        "Please open an issue with this stack trace at https://github.com/nodejs/node/issues\n");
    }
    this.__ntsc_context.ticketKeys = keys;
  }
}

/** Node's addContext RegExp: the pattern literally, `*` as `[^.]*`, the whole servername. */
function __ntsc_tls_servername_matches(pattern: string, name: string): boolean {
  return __ntsc_tls_wildcard_at(pattern, 0, name, 0);
}

function __ntsc_tls_wildcard_at(pattern: string, at: number, name: string, from: number): boolean {
  if (at === pattern.byteLength) return from === name.byteLength;
  const code = pattern.byteAt(at);
  if (code === 42) {
    let end = from;
    while (true) {
      if (__ntsc_tls_wildcard_at(pattern, at + 1, name, end)) return true;
      if (end >= name.byteLength || name.byteAt(end) === 46) return false;
      end += 1;
    }
  }
  if (from >= name.byteLength || name.byteAt(from) !== code) return false;
  return __ntsc_tls_wildcard_at(pattern, at + 1, name, from + 1);
}

function __ntsc_tls_protocols(value: unknown): string[] {
  const out: string[] = [];
  if (value instanceof Uint8Array) {
    // The wire list of convertALPNProtocols: names prefixed by their length.
    const wire: string = __ntsc_buffer_byte_string(value);
    let at = 0;
    while (at < wire.byteLength) {
      const size = wire.byteAt(at);
      __ntsc_array_push_native(out, wire.byteSlice(at + 1, at + 1 + size));
      at += 1 + size;
    }
    return out;
  }
  if (!Array.isArray(value)) return out;
  const list = value as unknown[];
  let index = 0;
  while (index < list.length) {
    if (typeof list[index] === "string") __ntsc_array_push_native(out, list[index] as string);
    index += 1;
  }
  return out;
}

function __ntsc_tls_createServer(optionsOrListener?: unknown, listener?: __NtscTlsListener): __ntsc_tls_Server {
  if (typeof optionsOrListener === "function") return new __ntsc_tls_Server({}, optionsOrListener as __NtscTlsListener);
  return new __ntsc_tls_Server(optionsOrListener === undefined ? {} : optionsOrListener, listener);
}

let __ntsc_tls_warned_unauthorized = false;
let __ntsc_tls_warned_ip_servername = false;

/** Copies every own key of a plain options object (Node's ObjectAssign). */
function __ntsc_tls_assign(into: Record<string, unknown>, source: unknown): void {
  if (source === null || source === undefined || typeof source !== "object") return;
  const keys = __ntsc_json_object_keys_api(source);
  let index = 0;
  while (index < keys.length) {
    into[keys[index]!] = __ntsc_tls_option(source, keys[index]!);
    index += 1;
  }
}

/**
 * Node's tls.connect(options, cb?) / (port, host?, options?, cb?) / (path,
 * options?, cb?), as normalizeConnectArgs reads them; then a client TLSSocket
 * over options.socket or a TCP connection of its own.
 */
function __ntsc_tls_connect(...args: unknown[]): __ntsc_tls_TLSSocket {
  const options: Record<string, unknown> = {};
  let callback: __NtscTlsListener | undefined = undefined;
  const last = args.length > 0 ? args[args.length - 1] : undefined;
  if (typeof last === "function") callback = last as __NtscTlsListener;
  const first = args.length > 0 ? args[0] : undefined;
  if (first !== null && typeof first === "object") __ntsc_tls_assign(options, first);
  else if (typeof first === "string" && Number.isNaN(Number(first))) options["path"] = first;
  else if (first !== undefined && typeof first !== "function") {
    options["port"] = first;
    if (args.length > 1 && typeof args[1] === "string") options["host"] = args[1];
  }
  const second = args.length > 1 ? args[1] : undefined;
  const third = args.length > 2 ? args[2] : undefined;
  if (second !== null && typeof second === "object") __ntsc_tls_assign(options, second);
  else if (third !== null && typeof third === "object") __ntsc_tls_assign(options, third);
  // Node's getAllowUnauthorized: NODE_TLS_REJECT_UNAUTHORIZED=0 makes false the
  // default of rejectUnauthorized (the options given still win), with a warning once.
  const allowUnauthorized = __ntsc_process_env_value("NODE_TLS_REJECT_UNAUTHORIZED") === "0";
  if (allowUnauthorized && !__ntsc_tls_warned_unauthorized) {
    __ntsc_tls_warned_unauthorized = true;
    __ntsc_process_emit_warning("Setting the NODE_TLS_REJECT_UNAUTHORIZED environment variable to '0' makes TLS connections and HTTPS requests insecure by disabling certificate verification.");
  }
  if (options["rejectUnauthorized"] === undefined) options["rejectUnauthorized"] = !allowUnauthorized;
  options["rejectUnauthorized"] = options["rejectUnauthorized"] !== false;
  const given = options["socket"];
  // Node's exports.connect: `options.secureContext || tls.createSecureContext(options)`, through the module's member
  // (read by name, as a program that replaces tls.createSecureContext expects to be called).
  let secureContext = options["secureContext"];
  if (!secureContext) {
    const make = __ntsc_tls_option(__ntsc_tls, "createSecureContext");
    if (typeof make === "function") secureContext = (make as (options: unknown) => unknown)(options);
  }
  const socket = new __ntsc_tls_TLSSocket(given, {
    isServer: false,
    allowHalfOpen: options["allowHalfOpen"],
    highWaterMark: options["highWaterMark"],
    ALPNProtocols: options["ALPNProtocols"],
    secureContext,
    signal: options["signal"],
  });
  socket.__ntsc_connect_options = options;
  if (callback !== undefined) socket.once("secureConnect", callback);
  // Node's tlssock._releaseControl(): a tls.connect socket's errors are its own.
  socket.__ntsc_release();
  const owned = given === undefined || given === null;
  if (owned) {
    const timeout = options["timeout"];
    if (typeof timeout === "number" && timeout > 0) socket.setTimeout(timeout);
    // Node: tlssock.connect(options, tlssock._start).
    socket.__ntsc_started = true;
    socket.connect(options);
  }
  const servername = options["servername"];
  if (typeof servername === "string" && servername.byteLength > 0) {
    if (!__ntsc_tls_warned_ip_servername && (parseIpv4(servername) !== null || parseIpv6(servername) !== null)) {
      __ntsc_process_emit_warning("Setting the TLS ServerName to an IP address is not permitted by RFC 6066. This will be ignored in a future version.", "DeprecationWarning", "DEP0123");
      __ntsc_tls_warned_ip_servername = true;
    }
    socket.setServername(servername);
  }
  // Node's tlssock._start() for a socket handed over (a connecting one waits for its 'connect').
  if (!owned) socket.__ntsc_start();
  return socket;
}

/**
 * The OpenSSL error a failure of the core is, as Node shows it: the record
 * layer's checks (core/tls13/record-header.ts) and a first record that is no
 * ServerHello. Node's message also carries OpenSSL's thread id and source
 * line; the code, library, function and reason are OpenSSL's.
 */
/** OpenSSL's reason for each fatal alert a peer sends (its SSL_R_*_ALERT_* table, as Node shows it). */
const __ntsc_tls_ALERT_REASONS: { alert: number; reason: string }[] = [
  { alert: 10, reason: "ssl/tls alert unexpected message" }, { alert: 20, reason: "ssl/tls alert bad record mac" },
  { alert: 21, reason: "tlsv1 alert decryption failed" }, { alert: 22, reason: "tlsv1 alert record overflow" },
  { alert: 30, reason: "ssl/tls alert decompression failure" }, { alert: 40, reason: "ssl/tls alert handshake failure" },
  { alert: 41, reason: "ssl/tls alert no certificate" }, { alert: 42, reason: "ssl/tls alert bad certificate" },
  { alert: 43, reason: "ssl/tls alert unsupported certificate" }, { alert: 44, reason: "ssl/tls alert certificate revoked" },
  { alert: 45, reason: "ssl/tls alert certificate expired" }, { alert: 46, reason: "ssl/tls alert certificate unknown" },
  { alert: 47, reason: "ssl/tls alert illegal parameter" }, { alert: 48, reason: "tlsv1 alert unknown ca" },
  { alert: 49, reason: "tlsv1 alert access denied" }, { alert: 50, reason: "tlsv1 alert decode error" },
  { alert: 51, reason: "tlsv1 alert decrypt error" }, { alert: 60, reason: "tlsv1 alert export restriction" },
  { alert: 70, reason: "tlsv1 alert protocol version" }, { alert: 71, reason: "tlsv1 alert insufficient security" },
  { alert: 80, reason: "tlsv1 alert internal error" }, { alert: 86, reason: "tlsv1 alert inappropriate fallback" },
  { alert: 90, reason: "tlsv1 alert user cancelled" }, { alert: 100, reason: "tlsv1 alert no renegotiation" },
  { alert: 109, reason: "tlsv13 alert missing extension" }, { alert: 110, reason: "tlsv1 unsupported extension" },
  { alert: 111, reason: "tlsv1 certificate unobtainable" }, { alert: 112, reason: "tlsv1 unrecognized name" },
  { alert: 113, reason: "tlsv1 bad certificate status response" }, { alert: 114, reason: "tlsv1 bad certificate hash value" },
  { alert: 115, reason: "tlsv1 alert unknown psk identity" }, { alert: 116, reason: "tlsv13 alert certificate required" },
  { alert: 120, reason: "tlsv1 alert no application protocol" },
];

function __ntsc_tls_hex_digits(value: number, width: number): string {
  let out = "";
  let rest = value;
  while (out.byteLength < width) {
    out = "0123456789ABCDEF".byteSlice(rest % 16, rest % 16 + 1) + out;
    rest = Math.floor(rest / 16);
  }
  return out;
}

/** OpenSSL's error for a fatal alert the peer sent: reason 1000 + the alert number, "SSL alert number N" after it. */
function __ntsc_tls_alert_error(alert: number): Error | null {
  let index = 0;
  while (index < __ntsc_tls_ALERT_REASONS.length) {
    const entry = __ntsc_tls_ALERT_REASONS[index]!;
    index += 1;
    if (entry.alert !== alert) continue;
    const error = new Error("error:0A" + __ntsc_tls_hex_digits(1000 + alert, 6) + ":SSL routines:ssl3_read_bytes:" + entry.reason + ":SSL alert number " + alert);
    __ntsc_tls_set(error, "library", "SSL routines");
    __ntsc_tls_set(error, "reason", entry.reason);
    const words = __ntsc_tls_split(entry.reason.toUpperCase(), " ", 16);
    let code = "ERR_SSL";
    let at = 0;
    while (at < words.length) {
      code += "_" + words[at]!;
      at += 1;
    }
    __ntsc_tls_set(error, "code", code);
    return error;
  }
  return null;
}

/**
 * Client authentication a server asks for: null without `requestCert`, else the policy of the engine: `reject`
 * (rejectUnauthorized, Node's server default is true) fails a client without a certificate in the handshake and
 * drops one whose chain did not verify against `ca` right after it (Node's onServerSocketSecure); `judge` is
 * OpenSSL's verdict for a presented chain (core/tls13/server-client-auth.ts).
 */
function __ntsc_tls_client_auth(contextOptions: unknown, socketOptions: unknown): ClientAuthPolicy | null {
  const fromContext = !!__ntsc_tls_option(contextOptions, "requestCert");
  const fromSocket = !!__ntsc_tls_option(socketOptions, "requestCert");
  if (!fromContext && !fromSocket) return null;
  // Either source asking to reject wins, as the stricter of the two; the socket's own options apply when the context does not ask.
  const reject = (fromContext && __ntsc_tls_option(contextOptions, "rejectUnauthorized") !== false) ||
    (fromSocket && __ntsc_tls_option(socketOptions, "rejectUnauthorized") !== false);
  return {
    reject,
    judge: (chain: Bytes[]): string => __ntsc_tls_judge_client_chain(chain, fromContext ? contextOptions : socketOptions),
  };
}

/** The verify code of a client's chain against the server's `ca` (or the default store): "" only when it verifies for client use. */
function __ntsc_tls_judge_client_chain(chain: Bytes[], options: unknown): string {
  const anchors = __ntsc_tls_anchors(options, __ntsc_tls_chain_issuers(chain));
  let code = "";
  try {
    code = chainVerdict(chain, anchors, Date.now(), "client");
    if (code.byteLength > 0) code = __ntsc_tls_code_of(__ntsc_tls_verify_error(code));
  } finally {
    let index = 0;
    while (index < anchors.length) {
      anchors[index]!.close();
      index += 1;
    }
  }
  return code;
}

/**
 * The `key` and `cert` of a client (or of its secure context) a server's CertificateRequest is answered with; null
 * when no certificate is configured (an empty Certificate goes out, as OpenSSL does). Loaded only now, so a key
 * this engine cannot sign with (EC: no ECDSA signer) fails the handshake that asks for it, never silently.
 */
function __ntsc_tls_client_identity(options: unknown): ClientIdentity | null {
  const source = __ntsc_tls_context_options(options);
  if (!__ntsc_tls_option(source, "cert") && !__ntsc_tls_option(source, "pfx")) return null;
  let material: __NtscTlsMaterial | null = null;
  try {
    material = __ntsc_tls_secure_context(source);
  } catch (failure) {
    throw __ntsc_tls_error("ERR_TLS_CLIENT_CERT_KEY_UNSUPPORTED", "ts-native cannot answer the server's CertificateRequest: " +
      "the client key is not an RSA or P-256 EC private key or does not match the certificate");
  }
  if (material.certificates.length === 0 || material.key === null) {
    if (material.key !== null) material.key.close();
    let at = 0;
    while (at < material.certificates.length) {
      material.certificates[at]!.close();
      at += 1;
    }
    return null;
  }
  return { chain: material.certificates, key: material.key };
}

/** OpenSSL's error for each failure of the core that has one: where it is raised and its reason, which also names the code. */
const __ntsc_tls_FAILURES: { core: string; hex: string; where: string; reason: string }[] = [
  { core: "TLS13_RECORD_PACKET_LENGTH", hex: "0A0000C6", where: "tls_get_more_records", reason: "packet length too long" },
  { core: "TLS13_RECORD_DATA_LENGTH", hex: "0A000092", where: "tls_validate_record_header", reason: "data length too long" },
  { core: "TLS13_RECORD_ENCRYPTED_LENGTH", hex: "0A000096", where: "tls_validate_record_header", reason: "encrypted length too long" },
  { core: "TLS13_RECORD_VERSION", hex: "0A00010B", where: "tls_validate_record_header", reason: "wrong version number" },
  { core: "TLS13_RECORD_HTTP_REQUEST", hex: "0A00009C", where: "tls_validate_record_header", reason: "http request" },
  { core: "TLS13_RECORD_HTTPS_PROXY", hex: "0A00009B", where: "tls_validate_record_header", reason: "https proxy request" },
  { core: "TLS13_RECORD_UNEXPECTED", hex: "0A0000F4", where: "ssl3_read_bytes", reason: "unexpected message" },
  { core: "TLS13_SERVER_NO_CERTIFICATE", hex: "0A000076", where: "tls_choose_sigalg", reason: "no suitable signature algorithm" },
  { core: "TLS13_SERVER_CLIENT_CERT_REQUIRED", hex: "0A0000C7", where: "tls_process_client_certificate", reason: "peer did not return a certificate" },
  { core: "TLS13_SERVER_NO_APPLICATION_PROTOCOL", hex: "0A0000EB", where: "tls_handle_alpn", reason: "no application protocol" },
  { core: "TLS13_RECORD_ALERT_LENGTH", hex: "0A0000CD", where: "ssl3_read_bytes", reason: "invalid alert" },
  { core: "TLS13_CLIENT_SERVER_HELLO", hex: "0A0000F4", where: "ossl_statem_client_read_transition", reason: "unexpected message" },
  { core: "TLS_NO_PROTOCOLS", hex: "0A0000BF", where: "tls_setup_handshake", reason: "no protocols available" },
  { core: "TLS_UNSUPPORTED_PROTOCOL", hex: "0A000102", where: "tls_early_post_process_client_hello", reason: "unsupported protocol" },
  { core: "TLS_INAPPROPRIATE_FALLBACK", hex: "0A000175", where: "tls_early_post_process_client_hello", reason: "inappropriate fallback" },
  { core: "TLS_NO_SHARED_CIPHER", hex: "0A0000C1", where: "tls_post_process_client_hello", reason: "no shared cipher" },
  { core: "TLS_BAD_RECORD_MAC", hex: "0A000119", where: "tls_get_more_records", reason: "decryption failed or bad record mac" },
  { core: "TLS12_DOWNGRADE", hex: "0A000175", where: "ssl_choose_client_version", reason: "inappropriate fallback" },
  { core: "TLS12_LEGACY_RENEGOTIATION", hex: "0A000152", where: "final_renegotiate", reason: "unsafe legacy renegotiation disabled" },
  { core: "TLS12_MESSAGE_ORDER", hex: "0A0000F4", where: "ossl_statem_client_read_transition", reason: "unexpected message" },
  { core: "TLS12_SIGNATURE", hex: "0A00007B", where: "tls_process_key_exchange", reason: "bad signature" },
  { core: "TLS12_FINISHED", hex: "0A000095", where: "tls_process_finished", reason: "digest check failed" },
];

function __ntsc_tls_openssl_failure(core: string): Error | null {
  if (core.startsWith("TLS13_ALERT_")) return __ntsc_tls_alert_error(Number(core.byteSlice(12)));
  for (const failure of __ntsc_tls_FAILURES) {
    if (failure.core !== core) continue;
    const error = new Error("error:" + failure.hex + ":SSL routines:" + failure.where + ":" + failure.reason);
    __ntsc_tls_set(error, "library", "SSL routines");
    __ntsc_tls_set(error, "reason", failure.reason);
    __ntsc_tls_set(error, "code", "ERR_SSL_" + __ntsc_tls_split(failure.reason.toUpperCase(), " ", 16).join("_"));
    return error;
  }
  return null;
}

// --- secure context: Node's SecureContext + configSecureContext --------------------------

/** What a secure context loads: the certificates of `cert` (leaf first) and the RSA key. */
interface __NtscTlsMaterial {
  certificates: Bytes[];
  key: CertificateSigner | null;
}

/** An OpenSSL error as Node shows it: `error:<hex>:<library>::<reason>`, with library and reason. */
function __ntsc_tls_openssl_error(code: string, hex: string, library: string, reason: string): Error {
  const error = new Error("error:" + hex + ":" + library + "::" + reason);
  if (code.byteLength > 0) __ntsc_tls_set(error, "code", code);
  __ntsc_tls_set(error, "library", library);
  __ntsc_tls_set(error, "reason", reason);
  return error;
}

/** util.inspect of what ERR_INVALID_ARG_VALUE shows here: a string, a list of them, a number. */
function __ntsc_tls_inspect(value: unknown): string {
  if (typeof value === "string") return __ntsc_errors_inspect_string(value);
  if (Array.isArray(value)) {
    const items = value as unknown[];
    if (items.length === 0) return "[]";
    let out = "[ ";
    let index = 0;
    while (index < items.length) {
      if (index > 0) out += ", ";
      out += __ntsc_tls_inspect(items[index]);
      index += 1;
    }
    return out + " ]";
  }
  return "" + value;
}

/** `%j` of Node's format: JSON for a string, the value otherwise. */
function __ntsc_tls_json(value: unknown): string {
  return typeof value === "string" ? __ntsc_errors_json_string(value) : "" + value;
}

function __ntsc_tls_listed(list: string[], text: string): boolean {
  let index = 0;
  while (index < list.length) {
    if (list[index] === text) return true;
    index += 1;
  }
  return false;
}

function __ntsc_tls_validate_string(value: unknown, name: string): void {
  if (typeof value !== "string") throw __ntsc_errors_invalid_arg_type(name, "of type string", value);
}

/** Node's validateKeyOrCertOption: a string or a byte view. */
function __ntsc_tls_validate_key_or_cert(name: string, value: unknown): void {
  if (typeof value !== "string" && !(value instanceof Uint8Array) && !(value instanceof DataView)) {
    throw __ntsc_errors_invalid_arg_type(name, "of type string or an instance of Buffer, TypedArray, or DataView", value);
  }
}

/** Node's validateInteger / validateInt32: a number, an integer, within [min, max]. */
function __ntsc_tls_validate_integer(value: unknown, name: string, min: number, max: number): void {
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type(name, "of type number", value);
  if (Math.floor(value) !== value || value === Infinity || value === -Infinity) throw __ntsc_errors_out_of_range(name, "an integer", value);
  if (value < min || value > max) throw __ntsc_errors_out_of_range(name, ">= " + min + " && <= " + max, value);
}

/** Node's toV: the protocol version setting (its default when nullish) must name a TLS version. */
function __ntsc_tls_validate_version(which: string, value: unknown, fallback: unknown): void {
  const version = value === undefined || value === null ? fallback : value;
  if (version === "TLSv1" || version === "TLSv1.1" || version === "TLSv1.2" || version === "TLSv1.3") return;
  throw __ntsc_tls_type_error("ERR_TLS_INVALID_PROTOCOL_VERSION", __ntsc_tls_json(version) + " is not a valid " + which + " TLS protocol version");
}

/**
 * The versions a secure context takes (Node's SecureContext::Init): `secureProtocol` alone, or `minVersion` to `maxVersion`, less the
 * ones `secureOptions` turns off. TLS 1.0 and 1.1 are not spoken: a range that ends there comes out empty (`min` above `max`).
 */
function __ntsc_tls_versions(options: unknown): VersionRange {
  const versions: VersionRange = { min: TLS12, max: TLS13 };
  const method = __ntsc_tls_option(options, "secureProtocol");
  if (typeof method === "string" && method.byteLength > 0) {
    if (method.startsWith("TLSv1_2_") || method.startsWith("SSLv23_")) versions.max = TLS12;
    else if (method.startsWith("TLSv1_")) versions.max = 0;
  } else {
    const least = __ntsc_tls_option(options, "minVersion") ?? __ntsc_tls_option(__ntsc_tls, "DEFAULT_MIN_VERSION");
    const most = __ntsc_tls_option(options, "maxVersion") ?? __ntsc_tls_option(__ntsc_tls, "DEFAULT_MAX_VERSION");
    if (least === "TLSv1.3") versions.min = TLS13;
    if (most === "TLSv1.2") versions.max = TLS12;
    else if (most !== "TLSv1.3") versions.max = 0;
  }
  const off = __ntsc_tls_option(options, "secureOptions");
  if (typeof off === "number") {
    // SSL_OP_NO_TLSv1_3 and SSL_OP_NO_TLSv1_2.
    if ((off & 0x20000000) !== 0 && versions.max === TLS13) versions.max = TLS12;
    if ((off & 0x08000000) !== 0 && versions.min === TLS12) versions.min = TLS13;
  }
  return versions;
}

const __ntsc_tls_PROTOCOL_METHODS = [
  "SSLv23_method", "SSLv23_server_method", "SSLv23_client_method",
  "TLS_method", "TLS_server_method", "TLS_client_method",
  "TLSv1_method", "TLSv1_server_method", "TLSv1_client_method",
  "TLSv1_1_method", "TLSv1_1_server_method", "TLSv1_1_client_method",
  "TLSv1_2_method", "TLSv1_2_server_method", "TLSv1_2_client_method",
];

/** Node's SecureContext::Init: the OpenSSL method names it knows; SSLv2 and SSLv3 are refused. */
function __ntsc_tls_validate_method(method: string): void {
  if (method === "SSLv2_method" || method === "SSLv2_server_method" || method === "SSLv2_client_method") {
    throw __ntsc_tls_type_error("ERR_TLS_INVALID_PROTOCOL_METHOD", "SSLv2 methods disabled");
  }
  if (method === "SSLv3_method" || method === "SSLv3_server_method" || method === "SSLv3_client_method") {
    throw __ntsc_tls_type_error("ERR_TLS_INVALID_PROTOCOL_METHOD", "SSLv3 methods disabled");
  }
  if (!__ntsc_tls_listed(__ntsc_tls_PROTOCOL_METHODS, method)) throw __ntsc_tls_type_error("ERR_TLS_INVALID_PROTOCOL_METHOD", "Unknown method: " + method);
}

/** The TLS 1.3 suites SSL_CTX_set_ciphersuites knows (OpenSSL 3.5). */
const __ntsc_tls_TLS13_SUITES = [
  "TLS_AES_128_GCM_SHA256", "TLS_AES_256_GCM_SHA384", "TLS_CHACHA20_POLY1305_SHA256",
  "TLS_AES_128_CCM_SHA256", "TLS_AES_128_CCM_8_SHA256", "TLS_SHA256_SHA256", "TLS_SHA384_SHA384",
];

/** The selection of each alias of the cipher table (decoded once from its hex). */
let __ntsc_tls_cipher_alias_selections: boolean[][] | null = null;

/** What a word of a cipher list selects: a cipher name or an alias; null when OpenSSL knows neither. */
function __ntsc_tls_cipher_word(word: string): boolean[] | null {
  const count = __ntsc_tls_openssl_ciphers.length;
  let index = 0;
  while (index < count) {
    if (__ntsc_tls_openssl_ciphers[index] === word) {
      const only: boolean[] = [];
      let at = 0;
      while (at < count) {
        __ntsc_array_push_native(only, at === index);
        at += 1;
      }
      return only;
    }
    index += 1;
  }
  if (__ntsc_tls_cipher_alias_selections === null) {
    const decoded: boolean[][] = [];
    let alias = 0;
    while (alias < __ntsc_tls_openssl_cipher_aliases.length) {
      const bits = __ntsc_tls_openssl_cipher_aliases[alias]![1]!;
      const selection: boolean[] = [];
      let at = 0;
      while (at < count) {
        const digit = "0123456789abcdef".byteIndexOf(bits.byteSlice(at >> 2, (at >> 2) + 1));
        __ntsc_array_push_native(selection, (digit & (8 >> (at & 3))) !== 0);
        at += 1;
      }
      __ntsc_array_push_native(decoded, selection);
      alias += 1;
    }
    __ntsc_tls_cipher_alias_selections = decoded;
  }
  index = 0;
  while (index < __ntsc_tls_openssl_cipher_aliases.length) {
    if (__ntsc_tls_openssl_cipher_aliases[index]![0] === word) return __ntsc_tls_cipher_alias_selections![index]!;
    index += 1;
  }
  return null;
}

/** OpenSSL's ITEM_SEP: ':', ' ', ';' and ',' separate the rules of a cipher list. */
function __ntsc_tls_cipher_separator(code: number): boolean {
  return code === 58 || code === 32 || code === 59 || code === 44;
}

/** The characters of a cipher-list word: letters, digits, '-', '_', '.', '='. */
function __ntsc_tls_cipher_word_char(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) ||
    code === 45 || code === 95 || code === 46 || code === 61;
}

/**
 * OpenSSL's ssl_cipher_process_rulestr over the cipher table: a rule adds its
 * selection, `-` takes it out (it can come back), `!` kills it (for good), `+`
 * only reorders; `A+B` selects what both select; `@STRENGTH` and
 * `@SECLEVEL=0..5` are commands. A word OpenSSL does not know is passed over;
 * a character no rule can hold is "invalid command" (false).
 */
function __ntsc_tls_cipher_rules(rules: string, active: boolean[], killed: boolean[]): boolean {
  let at = 0;
  while (at < rules.byteLength) {
    const first = rules.byteAt(at);
    if (__ntsc_tls_cipher_separator(first)) {
      at += 1;
      continue;
    }
    // 0 add, 1 delete, 2 order, 3 kill, 4 command
    let rule = 0;
    if (first === 45) rule = 1;
    else if (first === 43) rule = 2;
    else if (first === 33) rule = 3;
    else if (first === 64) rule = 4;
    if (rule !== 0) at += 1;
    let selection: boolean[] | null = null;
    let found = false;
    let command = "";
    while (true) {
      const start = at;
      while (at < rules.byteLength && __ntsc_tls_cipher_word_char(rules.byteAt(at))) at += 1;
      if (at === start) return false;
      const word = rules.byteSlice(start, at);
      if (rule === 4) {
        command = word;
        break;
      }
      const multi = at < rules.byteLength && rules.byteAt(at) === 43;
      if (multi) at += 1;
      const selected = __ntsc_tls_cipher_word(word);
      if (selected === null) {
        found = false;
        break;
      }
      if (selection === null) selection = selected;
      else {
        const both: boolean[] = [];
        let index = 0;
        while (index < selected.length) {
          __ntsc_array_push_native(both, selection[index]! && selected[index]!);
          index += 1;
        }
        selection = both;
      }
      found = true;
      if (!multi) break;
    }
    if (rule === 4) {
      const level = command.byteLength === 10 && command.startsWith("SECLEVEL=") ? command.byteAt(9) - 48 : -1;
      if (command !== "STRENGTH" && (level < 0 || level > 5)) return false;
      while (at < rules.byteLength && !__ntsc_tls_cipher_separator(rules.byteAt(at))) at += 1;
    } else if (found && selection !== null) {
      let index = 0;
      while (index < selection.length) {
        if (selection[index]!) {
          if (rule === 0 && !killed[index]!) active[index] = true;
          else if (rule === 1) active[index] = false;
          else if (rule === 3) {
            active[index] = false;
            killed[index] = true;
          }
        }
        index += 1;
      }
    } else {
      while (at < rules.byteLength && !__ntsc_tls_cipher_separator(rules.byteAt(at))) at += 1;
    }
  }
  return true;
}

/**
 * OpenSSL's SSL_CTX_set_cipher_list for a TLS 1.2 list: a SUITEB prefix
 * replaces the list, a leading DEFAULT is OpenSSL's default list first
 * (ALL:!COMPLEMENTOFDEFAULT:!eNULL); "invalid command" for a bad rule, "no
 * cipher match" when nothing is left. An empty list is Node's way of clearing
 * TLS 1.2 (not an error).
 */
function __ntsc_tls_validate_cipher_list(list: string): void {
  if (list.byteLength === 0) return;
  let rules = list;
  if (rules.startsWith("SUITEB128ONLY")) rules = "ECDHE-ECDSA-AES128-GCM-SHA256";
  else if (rules.startsWith("SUITEB128C2")) rules = "ECDHE-ECDSA-AES256-GCM-SHA384";
  else if (rules.startsWith("SUITEB128")) rules = "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384";
  else if (rules.startsWith("SUITEB192")) rules = "ECDHE-ECDSA-AES256-GCM-SHA384";
  const active: boolean[] = [];
  const killed: boolean[] = [];
  let index = 0;
  while (index < __ntsc_tls_openssl_ciphers.length) {
    __ntsc_array_push_native(active, false);
    __ntsc_array_push_native(killed, false);
    index += 1;
  }
  let valid = true;
  if (rules.startsWith("DEFAULT")) {
    valid = __ntsc_tls_cipher_rules("ALL:!COMPLEMENTOFDEFAULT:!eNULL", active, killed);
    rules = rules.byteSlice(7);
    if (rules.startsWith(":")) rules = rules.byteSlice(1);
  }
  if (valid && rules.byteLength > 0) valid = __ntsc_tls_cipher_rules(rules, active, killed);
  if (!valid) throw __ntsc_tls_openssl_error("ERR_SSL_INVALID_COMMAND", "0A000118", "SSL routines", "invalid command");
  index = 0;
  while (index < active.length) {
    if (active[index]!) return;
    index += 1;
  }
  throw __ntsc_tls_openssl_error("ERR_SSL_NO_CIPHER_MATCH", "0A0000B9", "SSL routines", "no cipher match");
}

/**
 * Node's processCiphers, then setCipherSuites and setCiphers: the TLS 1.3
 * entries (TLS_..., !TLS_...) go to the suites, the rest, joined by ':', to
 * OpenSSL's TLS 1.2 cipher list. No entry at all is ERR_INVALID_ARG_VALUE; a
 * suite list where OpenSSL knows no name is "no cipher match"; the TLS 1.2
 * list follows OpenSSL's rules (KNOWN_ISSUES §199).
 */
function __ntsc_tls_validate_ciphers(ciphers: string, name: string): void {
  const parts = __ntsc_tls_split(ciphers, ":", ciphers.byteLength + 1);
  let suites = 0;
  let known = 0;
  let list = "";
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    index += 1;
    if (part.byteLength === 0) continue;
    if (part.startsWith("TLS_") || part.startsWith("!TLS_")) {
      suites += 1;
      if (__ntsc_tls_listed(__ntsc_tls_TLS13_SUITES, part)) known += 1;
    } else {
      list += (list.byteLength > 0 ? ":" : "") + part;
    }
  }
  if (suites === 0 && list.byteLength === 0) throw __ntsc_errors_invalid_arg_value(name, __ntsc_tls_inspect(parts));
  if (suites > 0 && known === 0) throw __ntsc_tls_openssl_error("ERR_SSL_NO_CIPHER_MATCH", "0A0000B9", "SSL routines", "no cipher match");
  __ntsc_tls_validate_cipher_list(list);
}

/** The TLS groups of OpenSSL 3.5's default provider, lower case (names match without case). */
const __ntsc_tls_GROUPS = [
  "sect163k1", "sect163r1", "sect163r2", "sect193r1", "sect193r2", "sect233k1", "sect233r1", "sect239k1",
  "sect283k1", "sect283r1", "sect409k1", "sect409r1", "sect571k1", "sect571r1",
  "secp160k1", "secp160r1", "secp160r2", "secp192k1", "secp192r1", "prime192v1", "p-192", "secp224k1", "secp224r1", "p-224",
  "secp256k1", "secp256r1", "prime256v1", "p-256", "secp384r1", "p-384", "secp521r1", "p-521",
  "brainpoolp256r1", "brainpoolp384r1", "brainpoolp512r1", "brainpoolp256r1tls13", "brainpoolp384r1tls13", "brainpoolp512r1tls13",
  "x25519", "x448", "ffdhe2048", "ffdhe3072", "ffdhe4096", "ffdhe6144", "ffdhe8192",
  "mlkem512", "mlkem768", "mlkem1024", "x25519mlkem768", "x448mlkem1024", "secp256r1mlkem768", "secp384r1mlkem1024",
];

/**
 * Node's setECDHCurve: "auto", or OpenSSL's group list (":" between groups, "/"
 * between tuples, "*" marks a key share, "?" ignores an unknown name, DEFAULT).
 */
function __ntsc_tls_validate_curve(curve: string): void {
  if (curve === "auto" || curve.byteLength === 0) return;
  const tuples = __ntsc_tls_split(curve, "/", curve.byteLength + 1);
  let tuple = 0;
  while (tuple < tuples.length) {
    const groups = __ntsc_tls_split(tuples[tuple]!, ":", curve.byteLength + 1);
    tuple += 1;
    let index = 0;
    while (index < groups.length) {
      let group = groups[index]!;
      index += 1;
      let optional = false;
      while (group.startsWith("*") || group.startsWith("?")) {
        if (group.startsWith("?")) optional = true;
        group = group.byteSlice(1);
      }
      if (group === "DEFAULT" || __ntsc_tls_listed(__ntsc_tls_GROUPS, group.toLowerCase())) continue;
      if (optional && group.byteLength > 0) continue;
      throw __ntsc_tls_error("ERR_CRYPTO_OPERATION_FAILED", "Failed to set ECDH curve");
    }
  }
}

/** The leaf of each `cert` value, parsed when this engine can; the last RSA one is the RSA key's certificate. */
function __ntsc_tls_rsa_leaf_modulus(leaves: Bytes[]): Bytes | null {
  let found: Bytes | null = null;
  let index = 0;
  while (index < leaves.length) {
    let parsed: ParsedX509Certificate | null = null;
    try { parsed = parseX509Certificate(leaves[index]!); } catch (error) { parsed = null; }
    index += 1;
    if (parsed === null) continue;
    try {
      const modulus = parsed.rsaModulusBytes();
      if (modulus !== null) {
        if (found !== null) found.close();
        found = modulus;
      }
    } finally { parsed.close(); }
  }
  return found;
}

/** The SubjectPublicKeyInfo of the last P-256 leaf among `cert` values: the EC key's certificate. */
function __ntsc_tls_ec_leaf_spki(leaves: Bytes[]): Bytes | null {
  let found: Bytes | null = null;
  let index = 0;
  while (index < leaves.length) {
    let parsed: ParsedX509Certificate | null = null;
    try { parsed = parseX509Certificate(leaves[index]!); } catch (error) { parsed = null; }
    index += 1;
    if (parsed === null) continue;
    try {
      if (parsed.keyType === "ec-p256") {
        if (found !== null) found.close();
        found = parsed.spkiDer();
      }
    } finally { parsed.close(); }
  }
  return found;
}

/**
 * Node's createSecureContext: SecureContext(secureProtocol, secureOptions,
 * minVersion, maxVersion) then configSecureContext(context, options), their
 * checks in their order and with their errors. It loads `cert` and the RSA
 * `key`; OpenSSL's SSL_CTX_use_PrivateKey refuses a key that is not the one
 * of the certificate of its type ("key values mismatch"). A key this engine
 * cannot sign with (EC) in a list of keys is left out (KNOWN_ISSUES §192).
 */
function __ntsc_tls_secure_context(input: unknown): __NtscTlsMaterial {
  const options = input ? input : {};
  const secureProtocol = __ntsc_tls_option(options, "secureProtocol");
  const minVersion = __ntsc_tls_option(options, "minVersion");
  const maxVersion = __ntsc_tls_option(options, "maxVersion");
  let secureOptions = __ntsc_tls_option(options, "secureOptions");
  // SSL_OP_CIPHER_SERVER_PREFERENCE
  if (__ntsc_tls_option(options, "honorCipherOrder")) secureOptions = (typeof secureOptions === "number" ? secureOptions : 0) | 0x400000;
  if (secureProtocol) {
    if (minVersion !== undefined && minVersion !== null) {
      throw __ntsc_tls_type_error("ERR_TLS_PROTOCOL_VERSION_CONFLICT", "TLS protocol version " + __ntsc_tls_json(minVersion) + " conflicts with secureProtocol " + __ntsc_tls_json(secureProtocol));
    }
    if (maxVersion !== undefined && maxVersion !== null) {
      throw __ntsc_tls_type_error("ERR_TLS_PROTOCOL_VERSION_CONFLICT", "TLS protocol version " + __ntsc_tls_json(maxVersion) + " conflicts with secureProtocol " + __ntsc_tls_json(secureProtocol));
    }
  }
  __ntsc_tls_validate_version("minimum", minVersion, __ntsc_tls_option(__ntsc_tls, "DEFAULT_MIN_VERSION"));
  __ntsc_tls_validate_version("maximum", maxVersion, __ntsc_tls_option(__ntsc_tls, "DEFAULT_MAX_VERSION"));
  if (typeof secureProtocol === "string") __ntsc_tls_validate_method(secureProtocol);
  if (secureOptions) __ntsc_tls_validate_integer(secureOptions, "secureOptions", -9007199254740991, 9007199254740991);

  // configSecureContext(context, options, "options")
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw __ntsc_errors_invalid_arg_type("options", "of type object", options);
  }
  let ciphers = __ntsc_tls_option(options, "ciphers");
  if (ciphers === undefined) ciphers = __ntsc_tls_option(__ntsc_tls, "DEFAULT_CIPHERS");
  if (ciphers !== undefined && ciphers !== null) __ntsc_tls_validate_string(ciphers, "options.ciphers");
  const cipherText = ciphers ? ciphers as string : "" + __ntsc_tls_option(__ntsc_tls, "DEFAULT_CIPHERS");
  __ntsc_tls_validate_ciphers(cipherText, "options.ciphers");

  const ca = __ntsc_tls_option(options, "ca");
  if (ca) {
    const items = Array.isArray(ca) ? ca as unknown[] : [ca];
    let index = 0;
    while (index < items.length) {
      __ntsc_tls_validate_key_or_cert("options.ca", items[index]);
      index += 1;
    }
  }

  const material: __NtscTlsMaterial = { certificates: [], key: null };
  const leaves: Bytes[] = [];
  const cert = __ntsc_tls_option(options, "cert");
  if (cert) {
    const items = Array.isArray(cert) ? cert as unknown[] : [cert];
    let index = 0;
    while (index < items.length) {
      __ntsc_tls_validate_key_or_cert("options.cert", items[index]);
      const blocks = __ntsc_tls_certificates(items[index]);
      if (blocks.length === 0) throw __ntsc_tls_openssl_error("ERR_OSSL_PEM_NO_START_LINE", "0480006C", "PEM routines", "no start line");
      __ntsc_array_push_native(leaves, blocks[0]!);
      let at = 0;
      while (at < blocks.length) {
        __ntsc_array_push_native(material.certificates, blocks[at]!);
        at += 1;
      }
      index += 1;
    }
  }

  // OpenSSL's auto-chain: when `cert` brings only the leaf, the `ca` certificates that issue it (up to the root) complete the chain sent.
  if (ca && material.certificates.length === 1) {
    const anchors: Bytes[] = [];
    const caItems = Array.isArray(ca) ? ca as unknown[] : [ca];
    let caIndex = 0;
    while (caIndex < caItems.length) {
      const blocks = __ntsc_tls_certificates(caItems[caIndex]);
      let at = 0;
      while (at < blocks.length) {
        __ntsc_array_push_native(anchors, blocks[at]!);
        at += 1;
      }
      caIndex += 1;
    }
    let tail = material.certificates[0]!;
    let depth = 0;
    while (!__ntsc_x509_self_issued(tail) && depth < 10) {
      let next: Bytes | null = null;
      let at = 0;
      while (at < anchors.length && next === null) {
        if (__ntsc_x509_issued_by(tail, anchors[at]!)) next = anchors[at]!;
        at += 1;
      }
      if (next === null) break;
      __ntsc_array_push_native(material.certificates, next);
      tail = next;
      depth += 1;
    }
  }

  const key = __ntsc_tls_option(options, "key");
  const passphrase = __ntsc_tls_option(options, "passphrase");
  if (key) {
    const list = Array.isArray(key);
    const items = list ? key as unknown[] : [key];
    const certificateModulus = __ntsc_tls_rsa_leaf_modulus(leaves);
    const certificateSpki = __ntsc_tls_ec_leaf_spki(leaves);
    let failure: unknown = null;
    try {
      let index = 0;
      while (index < items.length) {
        const item = items[index];
        index += 1;
        const pem = list && __ntsc_tls_option(item, "pem") !== undefined ? __ntsc_tls_option(item, "pem") : item;
        const pass = list && __ntsc_tls_option(item, "passphrase") !== undefined ? __ntsc_tls_option(item, "passphrase") : passphrase;
        __ntsc_tls_validate_key_or_cert("options.key", pem);
        if (pass !== undefined && pass !== null) __ntsc_tls_validate_string(pass, "options.passphrase");
        let loaded: CertificateSigner | null = null;
        try { loaded = __ntsc_tls_private_key(pem); } catch (error) {
          if (!list) throw error;
          if (failure === null) failure = error;
          continue;
        }
        if ((certificateModulus !== null || certificateSpki !== null) && loaded.mismatches(certificateModulus, certificateSpki)) {
          loaded.close();
          throw __ntsc_tls_openssl_error("ERR_OSSL_X509_KEY_VALUES_MISMATCH", "05800074", "x509 certificate routines", "key values mismatch");
        }
        if (material.key !== null) material.key.close();
        material.key = loaded;
      }
    } finally {
      if (certificateModulus !== null) certificateModulus.close();
      if (certificateSpki !== null) certificateSpki.close();
    }
    if (material.key === null && failure !== null) throw failure;
  }

  const sigalgs = __ntsc_tls_option(options, "sigalgs");
  if (sigalgs !== undefined && sigalgs !== null) {
    __ntsc_tls_validate_string(sigalgs, "options.sigalgs");
    if (sigalgs === "") throw __ntsc_errors_invalid_arg_value("options.sigalgs", "''");
  }

  const privateKeyIdentifier = __ntsc_tls_option(options, "privateKeyIdentifier");
  const privateKeyEngine = __ntsc_tls_option(options, "privateKeyEngine");
  if (privateKeyIdentifier !== undefined && privateKeyIdentifier !== null) {
    if (privateKeyEngine === undefined || privateKeyEngine === null) {
      throw __ntsc_errors_invalid_arg_value("options.privateKeyEngine", __ntsc_tls_inspect(privateKeyEngine));
    }
    if (key) throw __ntsc_errors_invalid_arg_value("options.privateKeyIdentifier", __ntsc_tls_inspect(privateKeyIdentifier));
    if (typeof privateKeyIdentifier !== "string") {
      throw __ntsc_errors_invalid_arg_type("options.privateKeyIdentifier", "of type string or one of null or undefined", privateKeyIdentifier);
    }
    if (typeof privateKeyEngine !== "string") {
      throw __ntsc_errors_invalid_arg_type("options.privateKeyEngine", "of type string or one of null or undefined", privateKeyEngine);
    }
    // There are no OpenSSL engines to load here.
    throw __ntsc_tls_openssl_error("", "12800067", "DSO support routines", "could not load the shared library");
  }

  let ecdhCurve = __ntsc_tls_option(options, "ecdhCurve");
  if (ecdhCurve === undefined) {
    const fallback = __ntsc_tls_option(__ntsc_tls, "DEFAULT_ECDH_CURVE");
    ecdhCurve = fallback ? fallback : "auto";
  }
  __ntsc_tls_validate_string(ecdhCurve, "options.ecdhCurve");
  __ntsc_tls_validate_curve(ecdhCurve as string);

  const dhparam = __ntsc_tls_option(options, "dhparam");
  if (dhparam !== undefined && dhparam !== null) __ntsc_tls_validate_key_or_cert("options.dhparam", dhparam);

  const crl = __ntsc_tls_option(options, "crl");
  if (crl !== undefined && crl !== null) {
    const items = Array.isArray(crl) ? crl as unknown[] : [crl];
    let index = 0;
    while (index < items.length) {
      __ntsc_tls_validate_key_or_cert("options.crl", items[index]);
      index += 1;
    }
  }

  const sessionIdContext = __ntsc_tls_option(options, "sessionIdContext");
  if (sessionIdContext !== undefined && sessionIdContext !== null) __ntsc_tls_validate_string(sessionIdContext, "options.sessionIdContext");

  const clientCertEngine = __ntsc_tls_option(options, "clientCertEngine");
  if (typeof clientCertEngine === "string") {
    throw __ntsc_tls_openssl_error("", "12800067", "DSO support routines", "could not load the shared library");
  }
  if (clientCertEngine !== undefined && clientCertEngine !== null) {
    throw __ntsc_errors_invalid_arg_type("options.clientCertEngine", "of type string or one of null or undefined", clientCertEngine);
  }

  const ticketKeys = __ntsc_tls_option(options, "ticketKeys");
  if (ticketKeys !== undefined && ticketKeys !== null) {
    if (!(ticketKeys instanceof Uint8Array) && !(ticketKeys instanceof DataView)) {
      throw __ntsc_errors_invalid_arg_type("options.ticketKeys", "an instance of Buffer, TypedArray, or DataView", ticketKeys);
    }
    if (ticketKeys.byteLength !== 48) throw __ntsc_errors_invalid_arg_value("options.ticketKeys", "" + ticketKeys.byteLength, "must be exactly 48 bytes");
  }

  const sessionTimeout = __ntsc_tls_option(options, "sessionTimeout");
  if (sessionTimeout !== undefined && sessionTimeout !== null) __ntsc_tls_validate_integer(sessionTimeout, "options.sessionTimeout", 0, 2147483647);
  return material;
}

function __ntsc_tls_getCiphers(): string[] {
  return ["tls_aes_128_gcm_sha256"];
}

/** Node's createSecureContext: checked and loaded as Node does; the context keeps the options it was made from. */
// --- createSecurePair (lib/internal/tls/secure-pair.js, deprecated DEP0064) ----------------

/** One side of Node's DuplexPair: what it writes the other side reads. */
class __ntsc_tls_DuplexSocket extends __ntsc_stream_Duplex {
  __ntsc_other: __ntsc_tls_DuplexSocket | null;
  __ntsc_callback: (() => void) | null;
  constructor() {
    super();
    this.__ntsc_other = null;
    this.__ntsc_callback = null;
  }
  _read(_size: number): void {
    const callback = this.__ntsc_callback;
    if (callback !== null) {
      this.__ntsc_callback = null;
      callback();
    }
  }
  _write(chunk: unknown, _encoding: string, callback: (error?: unknown) => void): void {
    const other = this.__ntsc_other!;
    if (chunk instanceof Uint8Array && chunk.length === 0) {
      __ntsc_process_queue_tick(callback, []);
      return;
    }
    other.push(chunk);
    other.__ntsc_callback = (): void => { callback(); };
  }
  _final(callback: (error?: unknown) => void): void {
    const other = this.__ntsc_other!;
    other.on("end", (): void => { callback(); });
    other.push(null);
  }
}

/** Node's SecurePair: `encrypted` carries the TLS bytes, `cleartext` is the TLSSocket over its other side. */
class __ntsc_tls_SecurePair extends EventEmitter {
  server: unknown;
  credentials: unknown;
  encrypted: __ntsc_tls_DuplexSocket;
  cleartext: __ntsc_tls_TLSSocket;
  constructor(secureContext: unknown, isServer: boolean, requestCert: boolean, rejectUnauthorized: boolean, options: unknown) {
    super();
    const socket1 = new __ntsc_tls_DuplexSocket();
    const socket2 = new __ntsc_tls_DuplexSocket();
    socket1.__ntsc_other = socket2;
    socket2.__ntsc_other = socket1;
    this.server = __ntsc_tls_option(options, "server");
    this.credentials = secureContext;
    this.encrypted = socket1;
    const socketOptions: Record<string, unknown> = {};
    __ntsc_tls_assign(socketOptions, options);
    socketOptions["secureContext"] = secureContext;
    socketOptions["isServer"] = isServer;
    socketOptions["requestCert"] = requestCert;
    socketOptions["rejectUnauthorized"] = rejectUnauthorized;
    this.cleartext = new __ntsc_tls_TLSSocket(socket2, socketOptions);
    this.cleartext.once("secure", (): void => { this.emit("secure"); });
  }
  destroy(): void {
    this.cleartext.destroy();
    this.encrypted.destroy();
  }
}

let __ntsc_tls_secure_pair_warned = false;

/** tls.createSecurePair(context, isServer, requestCert, rejectUnauthorized, options): DEP0064 once, then a SecurePair. */
function __ntsc_tls_createSecurePair(secureContext?: unknown, isServer?: unknown, requestCert?: unknown, rejectUnauthorized?: unknown, options?: unknown): __ntsc_tls_SecurePair {
  if (!__ntsc_tls_secure_pair_warned) {
    __ntsc_tls_secure_pair_warned = true;
    __ntsc_process_emit_warning("tls.createSecurePair() is deprecated. Please use tls.TLSSocket instead.", "DeprecationWarning", "DEP0064");
  }
  const server = isServer === true;
  const context = secureContext === undefined || secureContext === null ? __ntsc_tls_createSecureContext() : secureContext;
  return new __ntsc_tls_SecurePair(context, server, requestCert === undefined ? !server : requestCert === true,
    rejectUnauthorized === true, options === undefined ? {} : options);
}

function __ntsc_tls_createSecureContext(options?: unknown): { context: unknown } {
  const material = __ntsc_tls_secure_context(options);
  if (material.key !== null) material.key.close();
  return { context: options === undefined ? {} : options };
}

/** Node's defaults, less the suites not spoken here. */
const __ntsc_tls_DEFAULT_MIN_VERSION = "TLSv1.2";
const __ntsc_tls_DEFAULT_MAX_VERSION = "TLSv1.3";
const __ntsc_tls_DEFAULT_ECDH_CURVE = "auto";
const __ntsc_tls_DEFAULT_CIPHERS = "TLS_AES_128_GCM_SHA256:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256";
const __ntsc_tls_CLIENT_RENEG_LIMIT = 3;
const __ntsc_tls_CLIENT_RENEG_WINDOW = 600;

/** Node's tls.convertALPNProtocols(protocols, out): the ALPN wire list (length-prefixed names) in out.ALPNProtocols. */
function __ntsc_tls_convertALPNProtocols(protocols: unknown, out: unknown): void {
  if (Array.isArray(protocols)) {
    const list = protocols as unknown[];
    let wire = "";
    let index = 0;
    while (index < list.length) {
      const name = "" + list[index];
      if (name.byteLength > 255) {
        const error = new RangeError("The byte length of the protocol at index " + index + " exceeds the maximum length. It must be <= 255. Received " + name.byteLength);
        __ntsc_tls_set(error, "code", "ERR_OUT_OF_RANGE");
        throw error;
      }
      wire += __ntsc_tls_byte(name.byteLength) + name;
      index += 1;
    }
    __ntsc_tls_set(out, "ALPNProtocols", __ntsc_buffer_from_byte_string(wire));
  } else if (protocols instanceof Uint8Array) {
    // A copy, so the caller's view can change afterwards.
    __ntsc_tls_set(out, "ALPNProtocols", __ntsc_buffer_from_byte_string(__ntsc_buffer_byte_string(protocols)));
  }
}

const __ntsc_tls = {
  TLSSocket: __ntsc_tls_TLSSocket,
  Server: __ntsc_tls_Server,
  connect: __ntsc_tls_connect,
  createServer: __ntsc_tls_createServer,
  checkServerIdentity: __ntsc_tls_checkServerIdentity,
  getCiphers: __ntsc_tls_getCiphers,
  createSecureContext: __ntsc_tls_createSecureContext,
  DEFAULT_MIN_VERSION: __ntsc_tls_DEFAULT_MIN_VERSION,
  DEFAULT_MAX_VERSION: __ntsc_tls_DEFAULT_MAX_VERSION,
  DEFAULT_ECDH_CURVE: __ntsc_tls_DEFAULT_ECDH_CURVE,
  DEFAULT_CIPHERS: __ntsc_tls_DEFAULT_CIPHERS,
  CLIENT_RENEG_LIMIT: __ntsc_tls_CLIENT_RENEG_LIMIT,
  CLIENT_RENEG_WINDOW: __ntsc_tls_CLIENT_RENEG_WINDOW,
  convertALPNProtocols: __ntsc_tls_convertALPNProtocols,
  rootCertificates: __ntsc_tls_bundled_roots,
  createSecurePair: __ntsc_tls_createSecurePair,
  getCACertificates: __ntsc_tls_getCACertificates,
  setDefaultCACertificates: __ntsc_tls_setDefaultCACertificates,
};

export {
  __ntsc_tls_TLSSocket as TLSSocket,
  __ntsc_tls_Server as Server,
  __ntsc_tls_connect as connect,
  __ntsc_tls_createServer as createServer,
  __ntsc_tls_checkServerIdentity as checkServerIdentity,
  __ntsc_tls_getCiphers as getCiphers,
  __ntsc_tls_createSecureContext as createSecureContext,
  __ntsc_tls_DEFAULT_MIN_VERSION as DEFAULT_MIN_VERSION,
  __ntsc_tls_DEFAULT_MAX_VERSION as DEFAULT_MAX_VERSION,
  __ntsc_tls_DEFAULT_ECDH_CURVE as DEFAULT_ECDH_CURVE,
  __ntsc_tls_DEFAULT_CIPHERS as DEFAULT_CIPHERS,
  __ntsc_tls_CLIENT_RENEG_LIMIT as CLIENT_RENEG_LIMIT,
  __ntsc_tls_CLIENT_RENEG_WINDOW as CLIENT_RENEG_WINDOW,
  __ntsc_tls_convertALPNProtocols as convertALPNProtocols,
  __ntsc_tls_bundled_roots as rootCertificates,
  __ntsc_tls_createSecurePair as createSecurePair,
  __ntsc_tls_getCACertificates as getCACertificates,
  __ntsc_tls_setDefaultCACertificates as setDefaultCACertificates,
  // Raw names for native:https.
  __ntsc_tls_TLSSocket,
  __ntsc_tls_Server,
  __ntsc_tls_ServerContext,
  __ntsc_tls_connect,
};
export default __ntsc_tls;
