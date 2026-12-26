// Oracle for packages/ts-native-compiler/src/features/http/runtime/parser.ts: what Node's own HTTPParser (llhttp) does with each raw input of cases.json.
const { HTTPParser, methods } = require('_http_common');
const kOnHeaders = HTTPParser.kOnHeaders | 0, kOnHeadersComplete = HTTPParser.kOnHeadersComplete | 0, kOnBody = HTTPParser.kOnBody | 0, kOnMessageComplete = HTTPParser.kOnMessageComplete | 0;
function run(kind, chunks, opts = {}) {
  const p = new HTTPParser();
  const events = [];
  p[kOnHeaders] = (h, url) => events.push(['headers', h, url]);
  p[kOnHeadersComplete] = (major, minor, headers, method, url, statusCode, statusMessage, upgrade, shouldKeepAlive) => {
    events.push(['hc', major, minor, headers, method === undefined ? null : methods[method], url, statusCode, statusMessage, upgrade, shouldKeepAlive]);
    return opts.skipBody ? 1 : 0;
  };
  p[kOnBody] = (b) => events.push(['body', b.toString('utf8')]);
  p[kOnMessageComplete] = () => events.push(['done']);
  p.initialize(kind === 'req' ? HTTPParser.REQUEST : HTTPParser.RESPONSE, {}, 0, opts.lenient ? 0x1ff : 0);
  for (const c of chunks) {
    const r = p.execute(Buffer.from(c, 'utf8'));
    if (r instanceof Error) { events.push(['error', r.code, r.reason, r.bytesParsed]); return events; }
    events.push(['exec', r]);
  }
  const f = p.finish();
  if (f instanceof Error) events.push(['finish-error', f.code, f.reason, f.bytesParsed]);
  return events;
}
const cases = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
for (const c of cases) console.log(JSON.stringify([c.name, run(c.kind, c.chunks, c.opts || {})]));
