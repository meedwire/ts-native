// native:tls: a TLS 1.3 key protects at most 2^24 records (RFC 8446 §5.5), so
// the writer renews its own with KeyUpdate before that and the reader follows.
// Both sides of a real connection are moved to the last record the key allows;
// what is written after it must still arrive. Not comparable with Node: the
// record counter is private there.
import tls from "native:tls";
import type { TLSSocket } from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { agent1Cert, agent1Key } from "./tls_keys.ts";

const LAST_RECORD = 16777215;

interface RecordKey { sequence: number }
interface KeyedSocket { __ntsc_read_traffic: RecordKey; __ntsc_write_traffic: RecordKey }

function isKeyed(socket: TLSSocket): socket is TLSSocket & KeyedSocket {
  return "__ntsc_read_traffic" in socket && "__ntsc_write_traffic" in socket;
}

let received = "";
const server = tls.createServer({ key: agent1Key, cert: agent1Cert }, (conn: TLSSocket): void => {
  if (isKeyed(conn)) conn.__ntsc_read_traffic.sequence = LAST_RECORD;
  conn.write("ready");
  conn.on("data", (chunk: Buffer): void => { received += chunk.toString(); });
  conn.on("end", (): void => {
    console.log("server received " + received);
    conn.end();
    server.close();
  });
});

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const conn = tls.connect({ port, host: "127.0.0.1", rejectUnauthorized: false });
  conn.on("error", (error: Error): void => { console.log("client error " + error.message); server.close(); });
  conn.once("data", (): void => {
    if (isKeyed(conn)) conn.__ntsc_write_traffic.sequence = LAST_RECORD;
    console.log("last record " + (isKeyed(conn) ? conn.__ntsc_write_traffic.sequence : -1));
    conn.write("one ");
    conn.write("two ");
    conn.end("three");
  });
  conn.on("close", (): void => { console.log("client closed"); });
});
