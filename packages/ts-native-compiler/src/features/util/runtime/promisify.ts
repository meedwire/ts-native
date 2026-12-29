/** `util.promisify`, woven only when a source imports it. */
/** util.promisify(fn): calls fn with a Node-style callback and settles with its error or value. */
export function __ntsc_util_promisify<T>(fn: (...args: unknown[]) => void): (...args: unknown[]) => Promise<T> {
  if (typeof fn !== "function") throw new TypeError("The \"original\" argument must be of type function");
  return (...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject) => {
    fn(...args, (error: unknown, value: T): void => {
      if (error !== null && error !== undefined) reject(error);
      else resolve(value);
    });
  });
}

export { __ntsc_util_promisify as promisify };
