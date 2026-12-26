// Port of test/parallel/test-http-client-defaults.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import __node_http from "native:http";
import "../common/index.ts";
import assert from "native:assert";
const ClientRequest = __node_http.ClientRequest;

{
  const req = new ClientRequest({ createConnection: () => {} });
  assert.strictEqual(req.path, '/');
  assert.strictEqual(req.method, 'GET');
}

{
  const req = new ClientRequest({ method: '', createConnection: () => {} });
  assert.strictEqual(req.path, '/');
  assert.strictEqual(req.method, 'GET');
}

{
  const req = new ClientRequest({ path: '', createConnection: () => {} });
  assert.strictEqual(req.path, '/');
  assert.strictEqual(req.method, 'GET');
}
