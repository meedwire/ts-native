// Typed port of Node's test/common/dns.js (v22.22.2): a naive DNS packet
// parser/serializer and lookup mocks. Adapted for TS Native Strong without
// changing what it computes: the sections and the type names are looked up
// with literal keys, the record fields are declared, and the error of
// errorLookupMock gets its fields through Object.assign (the same own
// properties). Upstream quirks are kept: a compressed name reads as the nested
// read result, and the MX branch passes the buffer as the offset.
import assert from "native:assert";
import os from "native:os";
import { isIP } from "native:net";
import { Buffer } from "native:buffer";
import process from "native:process";
import "native:string";

export const types = {
  A: 1,
  AAAA: 28,
  NS: 2,
  CNAME: 5,
  SOA: 6,
  PTR: 12,
  MX: 15,
  TXT: 16,
  ANY: 255,
  CAA: 257,
};
export type RecordType = keyof typeof types;

export const classes = {
  IN: 1,
};

/** A name read from a packet; a compression pointer reads as the nested read (upstream quirk). */
export interface DomainRead {
  nread: number;
  domain: string | DomainRead;
}

export interface ResourceRecord {
  domain: string | DomainRead;
  cls?: number;
  type?: RecordType;
  ttl?: number;
  address?: string;
  entries?: string[];
  priority?: number;
  exchange?: string | DomainRead;
  value?: string | DomainRead;
  nsname?: string | DomainRead;
  hostmaster?: string | DomainRead;
  serial?: number;
  refresh?: number;
  retry?: number;
  expire?: number;
  minttl?: number;
  critical?: boolean | number;
  issue?: string;
}

export interface DNSPacket {
  id: number;
  flags: number;
  questions: ResourceRecord[];
  answers: ResourceRecord[];
  authorityAnswers: ResourceRecord[];
  additionalRecords: ResourceRecord[];
}

/** What writeDNSPacket takes: flags and the sections other than questions may be left out. */
export interface DNSPacketInput {
  id: number;
  flags?: number;
  questions: ResourceRecord[];
  answers?: ResourceRecord[] | null;
  authorityAnswers?: ResourceRecord[] | null;
  additionalRecords?: ResourceRecord[] | null;
}

// Naïve DNS parser/serializer.

function readDomainFromPacket(buffer: Buffer, offset: number): DomainRead {
  assert.ok(offset < buffer.length);
  const length = buffer[offset]!;
  if (length === 0) {
    return { nread: 1, domain: "" };
  } else if ((length & 0xC0) === 0) {
    offset += 1;
    const chunk = buffer.toString("ascii", offset, offset + length);
    // Read the rest of the domain.
    const { nread, domain } = readDomainFromPacket(buffer, offset + length);
    return {
      nread: 1 + length + nread,
      domain: domain ? `${chunk}.${domain}` : chunk,
    };
  }
  // Pointer to another part of the packet.
  assert.strictEqual(length & 0xC0, 0xC0);
  const pointeeOffset = buffer.readUInt16BE(offset) & ~0xC000;
  return {
    nread: 2,
    domain: readDomainFromPacket(buffer, pointeeOffset),
  };
}

const SECTION_NAMES = ["questions", "answers", "authorityAnswers", "additionalRecords"];

export function parseDNSPacket(buffer: Buffer): DNSPacket {
  assert.ok(buffer.length > 12);

  const id = buffer.readUInt16BE(0);
  const flags = buffer.readUInt16BE(2);

  const counts: number[] = [
    buffer.readUInt16BE(4),
    buffer.readUInt16BE(6),
    buffer.readUInt16BE(8),
    buffer.readUInt16BE(10),
  ];
  const sections: ResourceRecord[][] = [[], [], [], []];

  let offset = 12;
  for (let section = 0; section < SECTION_NAMES.length; section++) {
    const sectionName = SECTION_NAMES[section];
    const count = counts[section]!;
    for (let i = 0; i < count; ++i) {
      const { nread, domain } = readDomainFromPacket(buffer, offset);
      offset += nread;

      const type = buffer.readUInt16BE(offset);

      const rr: ResourceRecord = {
        domain,
        cls: buffer.readUInt16BE(offset + 2),
      };
      offset += 4;

      for (const [name, value] of Object.entries(types)) {
        if (value === type)
          rr.type = name as RecordType;
      }

      if (sectionName !== "questions") {
        rr.ttl = buffer.readInt32BE(offset);
        const dataLength = buffer.readUInt16BE(offset);
        offset += 6;

        switch (type) {
          case types.A:
            assert.strictEqual(dataLength, 4);
            rr.address = `${buffer[offset + 0]}.${buffer[offset + 1]}.` +
                         `${buffer[offset + 2]}.${buffer[offset + 3]}`;
            break;
          case types.AAAA:
            assert.strictEqual(dataLength, 16);
            rr.address = buffer.toString("hex", offset, offset + 16)
                               .replace(/(.{4}(?!$))/g, "$1:");
            break;
          case types.TXT:
          {
            let position = offset;
            const entries: string[] = [];
            rr.entries = entries;
            while (position < offset + dataLength) {
              const txtLength = buffer[offset]!;
              entries.push(buffer.toString("utf8",
                                           position + 1,
                                           position + 1 + txtLength));
              position += 1 + txtLength;
            }
            assert.strictEqual(position, offset + dataLength);
            break;
          }
          case types.MX:
          {
            // @ts-expect-error: upstream passes the buffer as the offset (Node throws ERR_INVALID_ARG_TYPE).
            rr.priority = buffer.readInt16BE(buffer, offset);
            offset += 2;
            const { nread, domain } = readDomainFromPacket(buffer, offset);
            rr.exchange = domain;
            assert.strictEqual(nread, dataLength);
            break;
          }
          case types.NS:
          case types.CNAME:
          case types.PTR:
          {
            const { nread, domain } = readDomainFromPacket(buffer, offset);
            rr.value = domain;
            assert.strictEqual(nread, dataLength);
            break;
          }
          case types.SOA:
          {
            const mname = readDomainFromPacket(buffer, offset);
            const rname = readDomainFromPacket(buffer, offset + mname.nread);
            rr.nsname = mname.domain;
            rr.hostmaster = rname.domain;
            const trailerOffset = offset + mname.nread + rname.nread;
            rr.serial = buffer.readUInt32BE(trailerOffset);
            rr.refresh = buffer.readUInt32BE(trailerOffset + 4);
            rr.retry = buffer.readUInt32BE(trailerOffset + 8);
            rr.expire = buffer.readUInt32BE(trailerOffset + 12);
            rr.minttl = buffer.readUInt32BE(trailerOffset + 16);

            assert.strictEqual(trailerOffset + 20, dataLength);
            break;
          }
          default:
            throw new Error(`Unknown RR type ${rr.type}`);
        }
        offset += dataLength;
      }

      sections[section]!.push(rr);

      assert.ok(offset <= buffer.length);
    }
  }

  assert.strictEqual(offset, buffer.length);
  return {
    id,
    flags,
    questions: sections[0]!,
    answers: sections[1]!,
    authorityAnswers: sections[2]!,
    additionalRecords: sections[3]!,
  };
}

function writeIPv6(ip: string): Buffer {
  const parts = ip.replace(/^:|:$/g, "").split(":");
  const buf = Buffer.alloc(16);

  let offset = 0;
  for (const part of parts) {
    if (part === "") {
      offset += 16 - 2 * (parts.length - 1);
    } else {
      buf.writeUInt16BE(parseInt(part, 16), offset);
      offset += 2;
    }
  }

  return buf;
}

function writeDomainName(domain: string): Buffer {
  return Buffer.concat(domain.split(".").map((label: string): Buffer => {
    assert(label.length < 64);
    return Buffer.concat([
      Buffer.from([label.length]),
      Buffer.from(label, "ascii"),
    ]);
  }).concat([Buffer.alloc(1)]));
}

type PacketPart = Uint8Array | Uint16Array | Int32Array | Uint32Array;

export function writeDNSPacket(parsed: DNSPacketInput): Buffer {
  const buffers: PacketPart[] = [];
  const kStandardResponseFlags = 0x8180;

  // A missing section counts as NaN, which a Uint16Array stores as 0 (as in Node).
  buffers.push(new Uint16Array([
    parsed.id,
    parsed.flags ?? kStandardResponseFlags,
    Number(parsed.questions?.length),
    Number(parsed.answers?.length),
    Number(parsed.authorityAnswers?.length),
    Number(parsed.additionalRecords?.length),
  ]));

  for (const q of parsed.questions) {
    assert(types[q.type!]);
    buffers.push(writeDomainName(q.domain as string));
    buffers.push(new Uint16Array([
      types[q.type!],
      q.cls === undefined ? classes.IN : q.cls,
    ]));
  }

  // `[].concat(answers, authorityAnswers, additionalRecords)`: an array section is spread, anything
  // else (undefined, null) is one entry.
  const records: (ResourceRecord | null | undefined)[] = [];
  for (const section of [parsed.answers, parsed.authorityAnswers, parsed.additionalRecords]) {
    if (Array.isArray(section)) for (const rr of section) records.push(rr);
    else records.push(section);
  }
  for (const rr of records) {
    if (!rr) continue;

    assert(types[rr.type!]);
    buffers.push(writeDomainName(rr.domain as string));
    buffers.push(new Uint16Array([
      types[rr.type!],
      rr.cls === undefined ? classes.IN : rr.cls,
    ]));
    buffers.push(new Int32Array([Number(rr.ttl)]));

    const rdLengthBuf = new Uint16Array(1);
    buffers.push(rdLengthBuf);

    switch (rr.type) {
      case "A":
        rdLengthBuf[0] = 4;
        buffers.push(new Uint8Array(rr.address!.split(".").map(Number)));
        break;
      case "AAAA":
        rdLengthBuf[0] = 16;
        buffers.push(writeIPv6(rr.address!));
        break;
      case "TXT": {
        const entries = rr.entries!;
        const total = entries.map((s: string): number => s.length).reduce((a: number, b: number): number => a + b);
        // Total length of all strings + 1 byte each for their lengths.
        rdLengthBuf[0] = entries.length + total;
        for (const txt of entries) {
          buffers.push(new Uint8Array([Buffer.byteLength(txt)]));
          buffers.push(Buffer.from(txt));
        }
        break;
      }
      case "MX":
        rdLengthBuf[0] = 2;
        buffers.push(new Uint16Array([Number(rr.priority)]));
        // fall through
      case "NS":
      case "CNAME":
      case "PTR":
      {
        const domain = writeDomainName((rr.exchange || rr.value) as string);
        rdLengthBuf[0] += domain.length;
        buffers.push(domain);
        break;
      }
      case "SOA":
      {
        const mname = writeDomainName(rr.nsname as string);
        const rname = writeDomainName(rr.hostmaster as string);
        rdLengthBuf[0] = mname.length + rname.length + 20;
        buffers.push(mname, rname);
        buffers.push(new Uint32Array([
          Number(rr.serial), Number(rr.refresh), Number(rr.retry), Number(rr.expire), Number(rr.minttl),
        ]));
        break;
      }
      case "CAA":
      {
        rdLengthBuf[0] = 5 + rr.issue!.length + 2;
        buffers.push(Buffer.from([Number(rr.critical)]));
        buffers.push(Buffer.from([Number(5)]));
        buffers.push(Buffer.from("issue" + rr.issue));
        break;
      }
      default:
        throw new Error(`Unknown RR type ${rr.type}`);
    }
  }

  return Buffer.concat(buffers.map((typedArray: PacketPart): Buffer => {
    const buf = Buffer.from(typedArray.buffer as ArrayBuffer,
                            typedArray.byteOffset,
                            typedArray.byteLength);
    if (os.endianness() === "LE") {
      if (typedArray.BYTES_PER_ELEMENT === 2) buf.swap16();
      if (typedArray.BYTES_PER_ELEMENT === 4) buf.swap32();
    }
    return buf;
  }));
}

export const mockedErrorCode = "ENOTFOUND";
export const mockedSysCall = "getaddrinfo";

/** The error a lookup mock passes on: an Error with the fields of a getaddrinfo failure. */
export interface LookupError extends Error {
  code: string;
  errno: string;
  syscall: string;
  hostname: string;
}

export function errorLookupMock(code: string = mockedErrorCode, syscall: string = mockedSysCall): (hostname: string, dnsopts: unknown, cb: (err: LookupError) => void) => void {
  return function lookupWithError(hostname: string, dnsopts: unknown, cb: (err: LookupError) => void): void {
    const err: LookupError = Object.assign(new Error(`${syscall} ${code} ${hostname}`), {
      code,
      errno: code,
      syscall,
      hostname,
    });
    cb(err);
  };
}

/** One address a mocked lookup answers with. */
export interface LookupAddress {
  address: string;
  family: number;
}

export function createMockedLookup(...addresses: string[]): (hostname: string, options: { all?: boolean }, cb: (err: null, address: string | LookupAddress[], family?: number) => void) => void {
  const entries: LookupAddress[] = addresses.map((address: string): LookupAddress => ({ address: address, family: isIP(address) }));

  // Create a DNS server which replies with a AAAA and a A record for the same host
  return function lookup(hostname: string, options: { all?: boolean }, cb: (err: null, address: string | LookupAddress[], family?: number) => void): void {
    if (options.all === true) {
      process.nextTick((): void => {
        cb(null, entries);
      });

      return;
    }

    process.nextTick((): void => {
      cb(null, entries[0]!.address, entries[0]!.family);
    });
  };
}
