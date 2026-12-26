/** TLS 1.3 Finished MAC over complete handshake messages. */
import { Bytes } from "../bytes";
import { constantTimeEqual, hmacSha256, sha256, wipe, zeroBytes } from "../tls/crypto";
import { hkdfExpandLabel } from "./key-schedule";

/** Inputs are borrowed; caller owns and wipes the returned verify_data. */
export function finishedData(trafficSecret: Bytes, transcript: Bytes): Bytes {
  if (trafficSecret.length !== 32 || transcript.length > 65536) throw new Error("TLS13_FINISHED_INPUT");
  const empty = zeroBytes(0);
  try {
    const hash = sha256(transcript);
    try {
      const key = hkdfExpandLabel(trafficSecret, "finished", empty, 32);
      try { return hmacSha256(key, hash); }
      finally { wipe(key); }
    } finally { wipe(hash); }
  } finally { empty.close(); }
}

export function verifyFinished(trafficSecret: Bytes, transcript: Bytes, supplied: Bytes): void {
  if (supplied.length !== 32) throw new Error("TLS13_FINISHED_LENGTH");
  const expected = finishedData(trafficSecret, transcript);
  try { if (!constantTimeEqual(supplied, expected)) throw new Error("TLS13_FINISHED_VERIFY"); }
  finally { wipe(expected); }
}
