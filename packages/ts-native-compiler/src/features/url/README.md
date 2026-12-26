# native:url

Node's `url` module for ts-native programs, as TypeScript compiled in and woven
only when a source (or another runtime) imports `native:url`.

- Legacy API with Node's algorithm: `url.parse(url, parseQueryString?, slashesDenoteHost?)`
  (`Url` with `protocol`, `slashes`, `auth`, `host`, `port`, `hostname`, `hash`,
  `search`, `query`, `pathname`, `path`, `href`), `url.format`, `url.resolve`.
- WHATWG `URL` (special schemes and default ports, host lowercasing, IPv4
  shorthand and IPv6 literals, dot segments, percent-encode sets, relative
  references against a base) and `URLSearchParams`.
- `urlToHttpOptions`, `fileURLToPath`, `pathToFileURL`.

Strings are UTF-8 bytes (the ts-native string contract): percent-encoding works
byte by byte.

The parsed `query` of `url.parse(text, true)` and the `query` object of
`url.format` go through native:querystring's `parse`/`stringify` (its
`runtime/core.ts`, the one copy, without Buffer), as Node's url uses its
querystring; `auth` uses the `decodeURIComponent`/`encodeURIComponent` globals
of native:globals. `URLSearchParams` keeps the WHATWG
application/x-www-form-urlencoded parser, a different algorithm.

Not yet: IDNA/punycode for non-ASCII hosts; setters of URL components (the
fields are plain values computed at parse time; `searchParams` changes do update
`search` and `href`).

`runtime/whatwg.ts` has the two WHATWG classes and is all that a program gets
when it only uses the global `URL`, `URLSearchParams` or the network of
features/web; `runtime/index.ts` has Node's API, over it.

Contract: `feature.contract.json`.
