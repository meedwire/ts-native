// Typed port of Node's test/common/tls.js (v22.22.2): a TLS 1.2 client socket
// that crafts its own handshake records (TestTLSSocket) and certificate helpers.
// writeCerts imports native:fs at the top (Node requires fs inside the function).
import crypto from "native:crypto";
import net from "native:net";
import fs from "native:fs";
import assert from "native:assert";
import { Buffer } from "native:buffer";
import { Set } from "native:set";
import "native:string";

export const ccs = Buffer.from("140303000101", "hex");

export class TestTLSSocket extends net.Socket {
  server_cert: Buffer | string;
  version: Buffer;
  handshake_list: Buffer[];
  ciphers: Buffer;
  pre_primary_secret: Buffer;
  primary_secret: Buffer | null;
  write_seq: number;
  client_random: Buffer;
  client_writeKey: Buffer = Buffer.alloc(0);
  client_writeIV: Buffer = Buffer.alloc(0);

  constructor(server_cert: Buffer | string) {
    super();
    this.server_cert = server_cert;
    this.version = Buffer.from("0303", "hex");
    this.handshake_list = [];
    // AES128-GCM-SHA256
    this.ciphers = Buffer.from("000002009c0", "hex");
    this.pre_primary_secret =
      Buffer.concat([this.version, crypto.randomBytes(46)]);
    this.primary_secret = null;
    this.write_seq = 0;
    this.client_random = crypto.randomBytes(32);

    this.on("handshake", (msg: Buffer): void => {
      this.handshake_list.push(msg);
    });

    this.on("server_random", (server_random: Buffer): void => {
      this.primary_secret = PRF12("sha256", this.pre_primary_secret,
                                  "primary secret",
                                  Buffer.concat([this.client_random,
                                                 server_random]),
                                  48);
      const key_block = PRF12("sha256", this.primary_secret,
                              "key expansion",
                              Buffer.concat([server_random,
                                             this.client_random]),
                              40);
      this.client_writeKey = key_block.slice(0, 16);
      this.client_writeIV = key_block.slice(32, 36);
    });
  }

  createClientHello(): Buffer {
    const compressions = Buffer.from("0100", "hex"); // null
    const msg = addHandshakeHeader(0x01, Buffer.concat([
      this.version, this.client_random, this.ciphers, compressions,
    ]));
    this.emit("handshake", msg);
    return addRecordHeader(0x16, msg);
  }

  createClientKeyExchange(): Buffer {
    const encrypted_pre_primary_secret = crypto.publicEncrypt({
      key: this.server_cert,
      padding: crypto.constants.RSA_PKCS1_PADDING,
    }, this.pre_primary_secret);
    const length = Buffer.alloc(2);
    length.writeUIntBE(encrypted_pre_primary_secret.length, 0, 2);
    const msg = addHandshakeHeader(0x10, Buffer.concat([
      length, encrypted_pre_primary_secret]));
    this.emit("handshake", msg);
    return addRecordHeader(0x16, msg);
  }

  createFinished(): Buffer {
    const shasum = crypto.createHash("sha256");
    shasum.update(Buffer.concat(this.handshake_list));
    const message_hash = shasum.digest();
    const r = PRF12("sha256", this.primary_secret!,
                    "client finished", message_hash, 12);
    const msg = addHandshakeHeader(0x14, r);
    this.emit("handshake", msg);
    return addRecordHeader(0x16, msg);
  }

  createIllegalHandshake(): Buffer {
    const illegal_handshake = Buffer.alloc(5);
    return addRecordHeader(0x16, illegal_handshake);
  }

  parseTLSFrame(buf: Buffer): Buffer {
    let offset = 0;
    const record = buf.slice(offset, 5);
    const type = record[0];
    const length = record.slice(3, 5).readUInt16BE(0);
    offset += 5;
    let remaining = buf.slice(offset, offset + length);
    if (type === 0x16) {
      do {
        remaining = this.parseTLSHandshake(remaining);
      } while (remaining.length > 0);
    }
    offset += length;
    return buf.slice(offset);
  }

  parseTLSHandshake(buf: Buffer): Buffer {
    let offset = 0;
    const handshake_type = buf[offset];
    if (handshake_type === 0x02) {
      const server_random = buf.slice(6, 6 + 32);
      this.emit("server_random", server_random);
    }
    offset += 1;
    const length = buf.readUIntBE(offset, 3);
    offset += 3;
    const handshake = buf.slice(0, offset + length);
    this.emit("handshake", handshake);
    offset += length;
    const remaining = buf.slice(offset);
    return remaining;
  }

  encrypt(plain: Buffer): Buffer {
    const type = plain.slice(0, 1);
    const version = plain.slice(1, 3);
    const nonce = crypto.randomBytes(8);
    const iv = Buffer.concat([this.client_writeIV.slice(0, 4), nonce]);
    const bob = crypto.createCipheriv("aes-128-gcm", this.client_writeKey, iv);
    const write_seq = Buffer.alloc(8);
    write_seq.writeUInt32BE(this.write_seq++, 4);
    const aad = Buffer.concat([write_seq, plain.slice(0, 5)]);
    bob.setAAD(aad);
    const encrypted1 = bob.update(plain.slice(5));
    const encrypted = Buffer.concat([encrypted1, bob.final()]);
    const tag = bob.getAuthTag();
    const length = Buffer.alloc(2);
    length.writeUInt16BE(nonce.length + encrypted.length + tag.length, 0);
    return Buffer.concat([type, version, length, nonce, encrypted, tag]);
  }
}

function addRecordHeader(type: number, frame: Buffer): Buffer {
  const record_layer = Buffer.from("0003030000", "hex");
  record_layer[0] = type;
  record_layer.writeUInt16BE(frame.length, 3);
  return Buffer.concat([record_layer, frame]);
}

function addHandshakeHeader(type: number, msg: Buffer): Buffer {
  const handshake_header = Buffer.alloc(4);
  handshake_header[0] = type;
  handshake_header.writeUIntBE(msg.length, 1, 3);
  return Buffer.concat([handshake_header, msg]);
}

function PRF12(algo: string, secret: Buffer, label: string, seed: Buffer, size: number): Buffer {
  const newSeed = Buffer.concat([Buffer.from(label, "utf8"), seed]);
  return P_hash(algo, secret, newSeed, size);
}

function P_hash(algo: string, secret: Buffer, seed: Buffer, size: number): Buffer {
  const result = Buffer.alloc(size);
  let hmac = crypto.createHmac(algo, secret);
  hmac.update(seed);
  let a: Buffer = hmac.digest();
  let j = 0;
  while (j < size) {
    hmac = crypto.createHmac(algo, secret);
    hmac.update(a);
    hmac.update(seed);
    const b: Buffer = hmac.digest();
    let todo = b.length;
    if (j + todo > size) {
      todo = size - j;
    }
    b.copy(result, j, 0, todo);
    j += todo;
    hmac = crypto.createHmac(algo, secret);
    hmac.update(a);
    a = hmac.digest();
  }
  return result;
}

export function assertIsCAArray(certs: readonly string[]): void {
  assert(Array.isArray(certs));
  assert(certs.length > 0);

  // The certificates looks PEM-encoded.
  for (const cert of certs) {
    const trimmed = cert.trim();
    assert.match(trimmed, /^-----BEGIN CERTIFICATE-----/);
    assert.match(trimmed, /-----END CERTIFICATE-----$/);
  }
}

/** The fields X509_comp() compares. */
export interface CertMetadata {
  serialNumber: string;
  issuer: string;
  subject: string;
}

export function extractMetadata(cert: string | Buffer): CertMetadata {
  const x509 = new crypto.X509Certificate(cert);
  return {
    serialNumber: x509.serialNumber,
    issuer: x509.issuer,
    subject: x509.subject,
  };
}

// To compare two certificates, we can just compare serialNumber, issuer,
// and subject like X509_comp(). We can't just compare two strings because
// the line endings or order of the fields may differ after PEM serdes by
// OpenSSL.
export function assertEqualCerts(a: (string | Buffer)[], b: (string | Buffer)[]): void {
  const setA = new Set<CertMetadata>(a.map(extractMetadata));
  const setB = new Set<CertMetadata>(b.map(extractMetadata));
  assert.deepStrictEqual(setA, setB);
}

export function includesCert(certs: (string | Buffer)[], cert: string | Buffer): boolean {
  const metadata = extractMetadata(cert);
  for (const c of certs) {
    const cMetadata = extractMetadata(c);
    if (cMetadata.serialNumber === metadata.serialNumber &&
        cMetadata.issuer === metadata.issuer &&
        cMetadata.subject === metadata.subject) {
      return true;
    }
  }
  return false;
}

// Dumps certs into a file to pass safely into test/fixtures/list-certs.js
export function writeCerts(certs: (string | Buffer)[], filename: string): void {
  for (const cert of certs) {
    const x509 = new crypto.X509Certificate(cert);
    fs.appendFileSync(filename, x509.toString());
  }
}
