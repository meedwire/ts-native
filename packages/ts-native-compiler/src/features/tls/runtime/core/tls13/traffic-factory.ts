/** Derive one TLS 1.3 record key/IV pair without retaining temporary secrets. */
import { Bytes } from "../bytes";
import { copyBytes, wipe, zeroBytes } from "../tls/crypto";
import { hkdfExpandLabel, trafficIv, trafficKey } from "./key-schedule";
import { Tls13Traffic } from "./records";

export function trafficFromSecret(secret: Bytes): Tls13Traffic {
  const key = trafficKey(secret);
  try {
    const iv = trafficIv(secret);
    try { return new Tls13Traffic(key, iv); }
    finally { wipe(iv); }
  } finally { wipe(key); }
}

/** Application traffic that can follow a KeyUpdate: keeps an erasing copy of its secret. */
export function applicationTrafficFromSecret(secret: Bytes): Tls13Traffic {
  const traffic = trafficFromSecret(secret);
  try {
    traffic.secret = copyBytes(secret, 0, -1, "erase");
    return traffic;
  } catch (error) { traffic.close(); throw error; }
}

/** RFC 8446 §7.2: application_traffic_secret_N+1 = HKDF-Expand-Label(secret_N, "traffic upd", "", 32). */
export function nextApplicationTraffic(traffic: Tls13Traffic): Tls13Traffic {
  const secret = traffic.secret;
  if (secret === null) throw new Error("TLS13_KEY_UPDATE_SECRET");
  const empty = zeroBytes(0);
  let next: Bytes;
  try { next = hkdfExpandLabel(secret, "traffic upd", empty, 32); }
  finally { empty.close(); }
  try { return applicationTrafficFromSecret(next); }
  finally { wipe(next); }
}
