/** The secrets of TLS 1.2 (RFC 5246 sections 6.3, 7.4.9 and 8.1, RFC 7627, RFC 5705). */
import { Bytes } from "../bytes";
import { copyBytes, sha256, tlsPrf, wipe } from "../tls/crypto";
import { Tls12Traffic } from "./records";

function joined(first: Bytes, second: Bytes): Bytes {
  const out = copyBytes(first);
  out.append(second);
  return out;
}

/**
 * The master secret. `transcript`, up to the ClientKeyExchange, binds it to this handshake (extended_master_secret); null for a peer without it.
 */
export function masterSecret(premaster: Bytes, clientRandom: Bytes, serverRandom: Bytes, transcript: Bytes | null): Bytes {
  const seed = transcript !== null ? sha256(transcript) : joined(clientRandom, serverRandom);
  try { return tlsPrf(premaster, transcript !== null ? "extended master secret" : "master secret", seed, 48); }
  finally { wipe(seed); }
}

/** What each end writes with. */
export function trafficKeys(master: Bytes, clientRandom: Bytes, serverRandom: Bytes): { client: Tls12Traffic; server: Tls12Traffic } {
  const seed = joined(serverRandom, clientRandom);
  const block = tlsPrf(master, "key expansion", seed, 40);
  const parts = [copyBytes(block, 0, 16, "erase"), copyBytes(block, 16, 16, "erase"), copyBytes(block, 32, 4, "erase"), copyBytes(block, 36, 4, "erase")];
  try { return { client: new Tls12Traffic(parts[0]!, parts[2]!), server: new Tls12Traffic(parts[1]!, parts[3]!) }; }
  finally { for (const part of parts) wipe(part); wipe(block); seed.close(); }
}

/** The Finished message of the end that `label` names, over the handshake so far. */
export function finishedMessage(master: Bytes, label: "client finished" | "server finished", transcript: Bytes): Bytes {
  const digest = sha256(transcript);
  try {
    const verify = tlsPrf(master, label, digest, 12);
    try {
      const message = new Bytes(16, "erase");
      message.push(20); message.push(0); message.push(0); message.push(12);
      message.append(verify);
      return message;
    } finally { wipe(verify); }
  } finally { digest.close(); }
}

/** What exportMaterial needs of a finished handshake, as one owned block: the master secret, then both randoms. */
export function exporterOf(master: Bytes, clientRandom: Bytes, serverRandom: Bytes): Bytes {
  const out = copyBytes(master, 0, -1, "erase");
  out.append(clientRandom);
  out.append(serverRandom);
  return out;
}

/** RFC 5705: a context that is absent and an empty one give different material. */
export function exportMaterial(exporter: Bytes, label: string, context: Bytes | null, length: number): Bytes {
  const master = copyBytes(exporter, 0, 48, "erase");
  const seed = copyBytes(exporter, 48, 64);
  try {
    if (context !== null) {
      seed.push((context.length >>> 8) & 255); seed.push(context.length & 255);
      seed.append(context);
    }
    return tlsPrf(master, label, seed, length);
  } finally { wipe(master); seed.close(); }
}
