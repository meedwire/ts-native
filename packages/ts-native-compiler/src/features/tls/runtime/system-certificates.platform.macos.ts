/**
 * The certificates of the Keychain that macOS trusts for a TLS server, chosen as Node chooses them (ReadMacOSKeychainCertificates): the ones
 * in the login and System keychains, not the roots Apple ships, which the bundled Mozilla list stands for.
 *
 * Security is loaded on the first use, not with the program.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u64, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { Bytes } from "./core/bytes";

const __ntsc_tls_c = foreign.lib("c");
const __ntsc_tls_dlopen = __ntsc_tls_c.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const __ntsc_tls_dlsym = __ntsc_tls_c.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const __ntsc_tls_release = foreign.indirect<(object: ptr) => void>();
const __ntsc_tls_make_text = foreign.indirect<(allocator: ptr, text: utf8, encoding: usize) => ptr>();
const __ntsc_tls_make_dictionary = foreign.indirect<(allocator: ptr, keys: ptr, values: ptr, count: usize, keyRules: ptr, valueRules: ptr) => ptr>();
const __ntsc_tls_make_array = foreign.indirect<(allocator: ptr, values: ptr, count: usize, rules: ptr) => ptr>();
const __ntsc_tls_size = foreign.indirect<(object: ptr) => usize>();
const __ntsc_tls_bytes_of = foreign.indirect<(data: ptr) => ptr>();
const __ntsc_tls_item = foreign.indirect<(array: ptr, index: usize) => ptr>();
const __ntsc_tls_entry = foreign.indirect<(dictionary: ptr, key: ptr) => ptr>();
// A small number is a tagged pointer, whose top bits a Number loses: it stays an exact word between the two calls.
const __ntsc_tls_number_entry = foreign.indirect<(dictionary: ptr, key: ptr) => u64>();
const __ntsc_tls_number_value = foreign.indirect<(number: u64, kind: usize, out: ptr) => i32>();
const __ntsc_tls_has = foreign.indirect<(dictionary: ptr, key: ptr) => i32>();
const __ntsc_tls_equal = foreign.indirect<(left: ptr, right: ptr) => i32>();
const __ntsc_tls_find_items = foreign.indirect<(query: ptr, out: ptr) => i32>();
const __ntsc_tls_copy_of = foreign.indirect<(object: ptr) => ptr>();
const __ntsc_tls_settings_of = foreign.indirect<(certificate: ptr, domain: i32, out: ptr) => i32>();
const __ntsc_tls_make_policy = foreign.indirect<(server: i32, hostname: ptr) => ptr>();
const __ntsc_tls_make_trust = foreign.indirect<(certificates: ptr, policies: ptr, out: ptr) => i32>();
const __ntsc_tls_evaluate = foreign.indirect<(trust: ptr, error: ptr) => i32>();

/** kSecTrustSettingsResult: 1 trust as a root, 2 trust as a root though it is not self-issued, 3 deny. */
const RESULT_ROOT = 1;
const RESULT_AS_ROOT = 2;
const RESULT_DENY = 3;
/** SecTrustSettingsDomain: the user's, then the administrator's; both come before the system's. */
const DOMAINS = [0, 1];
const ITEM_NOT_FOUND = -25300;

class __ntsc_tls_Keychain {
  library: number;
  /** 64 bytes for what the calls write. */
  room: Bytes;
  private owned: number[];
  constructor(library: number) {
    this.library = library;
    this.room = new Bytes(64);
    this.owned = [];
  }
  call(name: string): number {
    const address = mem.addr(__ntsc_tls_dlsym(this.library, name));
    if (address === 0) throw new Error("ERR_FEATURE_UNAVAILABLE: Security has no " + name);
    return address;
  }
  constant(name: string): number { return mem.readUsize(this.call(name), 0); }
  /** Released with this object. */
  keep(object: number): number {
    if (object !== 0) this.owned.push(object);
    return object;
  }
  text(value: string): number { return this.keep(mem.addr(__ntsc_tls_make_text(this.call("CFStringCreateWithCString"), 0, value, 0x08000100))); }
  release(object: number): void { if (object !== 0) __ntsc_tls_release(this.call("CFRelease"), object); }
  close(): void {
    for (const object of this.owned) this.release(object);
    this.owned = [];
    this.room.close();
  }

  /** One trust setting's verdict on being an authority for TLS servers: "" when it says nothing of that. */
  private rule(dictionary: number, selfIssued: boolean): "" | "trusted" | "denied" {
    const has = (key: string): boolean => (__ntsc_tls_has(this.call("CFDictionaryContainsKey"), dictionary, this.text(key)) & 255) !== 0;
    // Narrowed to one application or one name: not a rule for everyone.
    if (has("kSecTrustSettingsApplication") || has("kSecTrustSettingsPolicyString")) return "";
    if (has("kSecTrustSettingsPolicy")) {
      const policy = mem.addr(__ntsc_tls_entry(this.call("CFDictionaryGetValue"), dictionary, this.text("kSecTrustSettingsPolicy")));
      const properties = mem.addr(__ntsc_tls_copy_of(this.call("SecPolicyCopyProperties"), policy));
      if (properties === 0) return "";
      const oid = mem.addr(__ntsc_tls_entry(this.call("CFDictionaryGetValue"), properties, this.constant("kSecPolicyOid")));
      const forServers = oid !== 0 && (__ntsc_tls_equal(this.call("CFEqual"), oid, this.constant("kSecPolicyAppleSSL")) & 255) !== 0;
      this.release(properties);
      if (!forServers) return "";
    }
    // A setting that names no result is left to the system's own evaluation, as Node does.
    if (!has("kSecTrustSettingsResult")) return "";
    const number = __ntsc_tls_number_entry(this.call("CFDictionaryGetValue"), dictionary, this.text("kSecTrustSettingsResult"));
    // kCFNumberSInt32Type
    if ((__ntsc_tls_number_value(this.call("CFNumberGetValue"), number, 3, this.room.data) & 255) === 0) return "";
    const result = mem.readU32(this.room.data, 0);
    if (result === RESULT_DENY) return "denied";
    return result === (selfIssued ? RESULT_ROOT : RESULT_AS_ROOT) ? "trusted" : "";
  }

  /** Whether the system itself, asked with nothing but this certificate, trusts it for a server. */
  private evaluates(certificate: number): boolean {
    mem.writeUsize(this.room.data, 0, certificate);
    const list = mem.addr(__ntsc_tls_make_array(this.call("CFArrayCreate"), 0, this.room.data, 1, this.call("kCFTypeArrayCallBacks")));
    const policy = mem.addr(__ntsc_tls_make_policy(this.call("SecPolicyCreateSSL"), 0, 0));
    mem.writeUsize(this.room.data, 0, 0);
    const made = __ntsc_tls_make_trust(this.call("SecTrustCreateWithCertificates"), list, policy, this.room.data);
    const trust = mem.readUsize(this.room.data, 0);
    const holds = made === 0 && (__ntsc_tls_evaluate(this.call("SecTrustEvaluateWithError"), trust, 0) & 255) !== 0;
    this.release(trust);
    this.release(policy);
    this.release(list);
    return holds;
  }

  trusts(certificate: number, selfIssued: boolean): boolean {
    let evaluated = false;
    for (const domain of DOMAINS) {
      mem.writeUsize(this.room.data, 0, 0);
      const status = __ntsc_tls_settings_of(this.call("SecTrustSettingsCopyTrustSettings"), certificate, domain, this.room.data);
      const settings = mem.readUsize(this.room.data, 0);
      if (status !== 0 && status !== ITEM_NOT_FOUND) continue;
      if (status === 0 && settings !== 0) {
        const count = __ntsc_tls_size(this.call("CFArrayGetCount"), settings);
        // An empty list is not the same as none: it trusts a root for everything.
        let verdict: "" | "trusted" | "denied" = count === 0 && selfIssued ? "trusted" : "";
        for (let index = 0; index < count && verdict === ""; index++) {
          verdict = this.rule(mem.addr(__ntsc_tls_item(this.call("CFArrayGetValueAtIndex"), settings, index)), selfIssued);
        }
        this.release(settings);
        if (verdict !== "") return verdict === "trusted";
      }
      if (!evaluated && this.evaluates(certificate)) return true;
      evaluated = true;
    }
    return false;
  }

  sameData(name: string, certificate: number, other: string): boolean {
    const left = mem.addr(__ntsc_tls_copy_of(this.call(name), certificate));
    const right = mem.addr(__ntsc_tls_copy_of(this.call(other), certificate));
    const same = left !== 0 && right !== 0 && (__ntsc_tls_equal(this.call("CFEqual"), left, right) & 255) !== 0;
    this.release(left);
    this.release(right);
    return same;
  }

  der(certificate: number): Bytes {
    const data = mem.addr(__ntsc_tls_copy_of(this.call("SecCertificateCopyData"), certificate));
    const length = __ntsc_tls_size(this.call("CFDataGetLength"), data);
    const out = new Bytes(length + 1);
    mem.copy(out.data, __ntsc_tls_bytes_of(this.call("CFDataGetBytePtr"), data), length);
    out.length = length;
    this.release(data);
    return out;
  }

  /** Every certificate of the user's keychains, an array to release (0 when there is none). */
  find(): number {
    const room = this.room.data;
    mem.writeUsize(room, 0, this.constant("kSecClass"));
    mem.writeUsize(room, 8, this.constant("kSecMatchLimit"));
    mem.writeUsize(room, 16, this.constant("kSecReturnRef"));
    mem.writeUsize(room, 24, this.constant("kSecClassCertificate"));
    mem.writeUsize(room, 32, this.constant("kSecMatchLimitAll"));
    mem.writeUsize(room, 40, this.constant("kCFBooleanTrue"));
    const query = this.keep(mem.addr(__ntsc_tls_make_dictionary(this.call("CFDictionaryCreate"), 0, room, mem.addr(room) + 24, 3,
      this.call("kCFTypeDictionaryKeyCallBacks"), this.call("kCFTypeDictionaryValueCallBacks"))));
    mem.writeUsize(room, 48, 0);
    return __ntsc_tls_find_items(this.call("SecItemCopyMatching"), query, mem.addr(room) + 48) === 0 ? mem.readUsize(room, 48) : 0;
  }
}

export function __ntsc_tls_system_ders(): Bytes[] {
  // RTLD_LAZY; both libraries are in the system's shared cache.
  const library = mem.addr(__ntsc_tls_dlopen("/System/Library/Frameworks/Security.framework/Security", 1));
  if (library === 0) return [];
  const keychain = new __ntsc_tls_Keychain(library);
  const out: Bytes[] = [];
  try {
    const found = keychain.keep(keychain.find());
    const count = found === 0 ? 0 : __ntsc_tls_size(keychain.call("CFArrayGetCount"), found);
    for (let index = 0; index < count; index++) {
      const certificate = mem.addr(__ntsc_tls_item(keychain.call("CFArrayGetValueAtIndex"), found, index));
      const selfIssued = keychain.sameData("SecCertificateCopyNormalizedIssuerSequence", certificate, "SecCertificateCopyNormalizedSubjectSequence");
      if (keychain.trusts(certificate, selfIssued)) out.push(keychain.der(certificate));
    }
    return out;
  } finally { keychain.close(); }
}
