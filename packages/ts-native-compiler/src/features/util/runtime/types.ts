/** `util.types`, the questions whose answer is in the value: no wrapper object, proxy, generator or external, which ts-native does not have. */
import {
  __NTSC_BRAND_ARRAY_BUFFER, __NTSC_BRAND_DATA_VIEW, __NTSC_BRAND_DATE, __NTSC_BRAND_ERROR, __NTSC_BRAND_MAP, __NTSC_BRAND_PROMISE, __NTSC_BRAND_REGEXP,
  __NTSC_BRAND_SET, __NTSC_BRAND_TYPED_ARRAY, __ntsc_util_brand,
} from "./brand.ts";

const __ntsc_util_types = {
  isAnyArrayBuffer: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_ARRAY_BUFFER,
  isArrayBuffer: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_ARRAY_BUFFER,
  isArrayBufferView: (value: unknown): boolean => {
    const brand = __ntsc_util_brand(value);
    return brand === __NTSC_BRAND_TYPED_ARRAY || brand === __NTSC_BRAND_DATA_VIEW;
  },
  isDataView: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_DATA_VIEW,
  isDate: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_DATE,
  isMap: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_MAP,
  isNativeError: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_ERROR,
  isPromise: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_PROMISE,
  isRegExp: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_REGEXP,
  isSet: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_SET,
  isTypedArray: (value: unknown): boolean => __ntsc_util_brand(value) === __NTSC_BRAND_TYPED_ARRAY,
  isUint8Array: (value: unknown): boolean => value instanceof Uint8Array,
};

export { __ntsc_util_types as types };
