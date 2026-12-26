/**
 * The checks OpenSSL's record layer makes on a record header, in its order
 * (tls_get_more_records, then tls_validate_record_header), so that a peer
 * that is not speaking TLS fails the way it does with OpenSSL:
 *   1. a length past OpenSSL's read buffer (2^14 + 320 + 5 + 7 bytes, less the
 *      header): TLS13_RECORD_PACKET_LENGTH;
 *   2. before a version is negotiated, a major version other than 3:
 *      TLS13_RECORD_HTTP_REQUEST / TLS13_RECORD_HTTPS_PROXY when the first
 *      record starts like an HTTP request or a proxy CONNECT, else
 *      TLS13_RECORD_VERSION; then a plaintext longer than 2^14:
 *      TLS13_RECORD_DATA_LENGTH;
 *   3. once TLS 1.3 is negotiated, a record version other than TLS 1.2's
 *      (TLS13_RECORD_VERSION) and a ciphertext past 2^14 + 256
 *      (TLS13_RECORD_ENCRYPTED_LENGTH);
 *   4. a content type that is none of ChangeCipherSpec, Alert, Handshake,
 *      ApplicationData: TLS13_RECORD_UNEXPECTED.
 */
import { Bytes } from "../bytes";
import { TLS13_CIPHERTEXT_LIMIT, TLS13_PLAINTEXT_LIMIT } from "./records";

/** OpenSSL's default read buffer, less the record header. */
export const TLS13_RECORD_BUFFER_LIMIT = 16711;

const HTTP_PREFIXES = ["GET ", "POST ", "HEAD ", "PATCH", "OPTIO", "DELET", "TRACE", "PUT "];

function startsWith(bytes: Bytes, offset: number, prefix: string): boolean {
  if (bytes.length - offset < prefix.byteLength) return false;
  for (let index = 0; index < prefix.byteLength; index++) {
    if (bytes.at(offset + index) !== prefix.byteAt(index)) return false;
  }
  return true;
}

/** Throws the core's code for the first check the 5-byte header at `offset` fails. */
export function checkRecordHeader(bytes: Bytes, offset: number, negotiated: boolean, first: boolean): void {
  const type = bytes.at(offset);
  const major = bytes.at(offset + 1);
  const minor = bytes.at(offset + 2);
  const length = bytes.at(offset + 3) * 256 + bytes.at(offset + 4);
  if (length > TLS13_RECORD_BUFFER_LIMIT) throw new Error("TLS13_RECORD_PACKET_LENGTH");
  if (!negotiated) {
    if (major !== 3) {
      if (first) {
        for (let index = 0; index < HTTP_PREFIXES.length; index++) {
          if (startsWith(bytes, offset, HTTP_PREFIXES[index]!)) throw new Error("TLS13_RECORD_HTTP_REQUEST");
        }
        if (startsWith(bytes, offset, "CONNE")) throw new Error("TLS13_RECORD_HTTPS_PROXY");
      }
      throw new Error("TLS13_RECORD_VERSION");
    }
    if (length > TLS13_PLAINTEXT_LIMIT) throw new Error("TLS13_RECORD_DATA_LENGTH");
  } else {
    if (major !== 3 || minor !== 3) throw new Error("TLS13_RECORD_VERSION");
    if (length > TLS13_CIPHERTEXT_LIMIT) throw new Error("TLS13_RECORD_ENCRYPTED_LENGTH");
  }
  if (type < 20 || type > 23) throw new Error("TLS13_RECORD_UNEXPECTED");
}

/** The alert descriptions of TLS 1.0-1.3 that end a connection (close_notify only closes it). */
const FATAL_ALERTS = [10, 20, 21, 22, 30, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 60, 70, 71, 80, 86, 90, 100,
  109, 110, 111, 112, 113, 114, 115, 116, 120];

/**
 * An Alert record's content (level, description): a known fatal alert throws
 * TLS13_ALERT_<description>; close_notify and descriptions no TLS version
 * defines are passed over (OpenSSL raises no error for them).
 */
export function checkAlert(bytes: Bytes, start: number, length: number): void {
  if (length !== 2) throw new Error("TLS13_RECORD_ALERT_LENGTH");
  const description = bytes.at(start + 1);
  for (let index = 0; index < FATAL_ALERTS.length; index++) {
    if (FATAL_ALERTS[index] === description) throw new Error("TLS13_ALERT_" + description);
  }
}
