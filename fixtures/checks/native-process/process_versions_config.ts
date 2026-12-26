// process.version, process.versions (node, openssl) and process.config: the
// Node API level ts-native follows and the build variables the Node tests read
// (node_shared_openssl, openssl_is_fips, the architectures). Compared with Node
// (the reference node v22.22.2 on the same machine).
import process from "native:process";
import { console } from "native:console";
import "native:string";

console.log("version " + process.version + " node " + process.versions.node);
const openssl = process.versions.openssl;
console.log("openssl major " + openssl.split(".")[0] + " has " + (openssl.length > 0));
const variables = process.config.variables;
console.log("shared " + variables.node_shared_openssl + " fips " + variables.openssl_is_fips + " use " + variables.node_use_openssl);
console.log("arch " + (variables.host_arch === process.arch) + " " + (variables.target_arch === process.arch));
console.log("defaults " + process.config.target_defaults.default_configuration);
