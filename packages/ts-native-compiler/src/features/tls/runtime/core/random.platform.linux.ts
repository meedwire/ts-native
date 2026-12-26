/** Linux getentropy requires glibc 2.25+ and a supported kernel. */
export { writeKernelRandom } from "./random.posix";
