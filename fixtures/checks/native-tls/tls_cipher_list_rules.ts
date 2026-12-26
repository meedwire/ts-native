// native:tls: the TLS 1.2 part of `ciphers` follows OpenSSL's cipher-list
// rules, as Node hands it to SSL_CTX_set_cipher_list: cipher names and aliases
// are case-sensitive, `-` takes a selection out (it can come back), `!` kills
// it for good, `+` only reorders, `A+B` selects what both select, `@STRENGTH`
// and `@SECLEVEL=0..5` are commands, DEFAULT counts only at the start, ':' ' '
// ';' ',' separate rules. Nothing left is "no cipher match"; a character no
// rule can hold is "invalid command". Compared with Node.
import tls from "native:tls";
import { console } from "native:console";
import "native:string";

const lists = [
  "HIGH", "ECDHE-RSA-AES128-GCM-SHA256", "DEFAULT@SECLEVEL=0", "AES128-SHA", "RC4", "NULL", "ALL", "!aNULL",
  "PSK", "DHE-RSA-AES256-SHA", "HIGH:!HIGH", "ECDHE+AESGCM", "kRSA", "aRSA", "FOOBAR:AES128-SHA", "DES-CBC3-SHA",
  "@SECLEVEL=0", "AES256-SHA:@SECLEVEL=0", "TLS_AES_128_GCM_SHA256:aes", "eNULL", "COMPLEMENTOFALL", "EXPORT",
  "SSLv3", "TLSv1.2", "CAMELLIA", "ARIA", "CHACHA20", "AESGCM", "SHA256", "aes256-sha", "FOOBARBAZ",
  "AES128-SHA:@FOO", "AES$", "AES128-SHA:AES$", "FOO$BAR:AES128-SHA", "@STRENGTH", "AES128-SHA:@STRENGTH",
  "AES128-SHA:@SECLEVEL=9", "AES128-SHA @SECLEVEL=0", "AES128-SHA,AES256-SHA", "AES128-SHA;FOO", "+AES128-SHA",
  "-AES128-SHA", "AES128-SHA:-AES128-SHA", "AES128-SHA:-AES128-SHA:AES128-SHA", "AES128-SHA:!AES128-SHA:AES128-SHA",
  "DEFAULT", "DEFAULT:!ALL", "DEFAULT:NULL-SHA", "AES128-SHA:!DEFAULT", "NULL-SHA:!DEFAULT", "SUITEB128",
  "SUITEB192:!ECDSA", "AES128-SHA+HIGH", "HIGH+AES128-SHA", "AES+AES128-SHA", "AES128+AES256", "ALL:!ALL:HIGH",
  "ECDHE+AESGCM:!ECDSA", "ALL:!aRSA:!aECDSA:!aNULL:!aPSK:!aSRP:!aDSS", "kRSA:!RSA", "UNKNOWN+HIGH",
  "HIGH:!AES:!CHACHA20:!CAMELLIA:!ARIA", "MEDIUM:!SEED", "ADH:!aNULL", "TLS_AES_128_GCM_SHA256:!AES128-SHA",
  // Node's tls.DEFAULT_CIPHERS
  "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256:ECDHE-RSA-AES128-GCM-SHA256:" +
    "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES256-GCM-SHA384:DHE-RSA-AES128-GCM-SHA256:" +
    "ECDHE-RSA-AES128-SHA256:DHE-RSA-AES128-SHA256:ECDHE-RSA-AES256-SHA384:DHE-RSA-AES256-SHA384:ECDHE-RSA-AES256-SHA256:" +
    "DHE-RSA-AES256-SHA256:HIGH:!aNULL:!eNULL:!EXPORT:!DES:!RC4:!MD5:!PSK:!SRP:!CAMELLIA",
];

let index = 0;
while (index < lists.length) {
  const ciphers = lists[index]!;
  index += 1;
  try {
    tls.createSecureContext({ ciphers });
    console.log("[" + ciphers + "]: ok");
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "?";
    console.log("[" + ciphers + "]: " + code);
  }
}
