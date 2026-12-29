/** The default export of native:util: one object with the names it always had, woven only for a source that imports it. The other names are imported by name. */
import { __ntsc_util_debuglog, __ntsc_util_format, __ntsc_util_inspect } from "./inspect.ts";
import { __ntsc_util_promisify } from "./promisify.ts";
import { __ntsc_util_extend } from "./extend.ts";

const __ntsc_util = {
  inspect: __ntsc_util_inspect,
  format: __ntsc_util_format,
  debuglog: __ntsc_util_debuglog,
  promisify: __ntsc_util_promisify,
  _extend: __ntsc_util_extend,
};

export default __ntsc_util;
