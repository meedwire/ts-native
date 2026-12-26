// CSS Color 4 §10: as contas entre os espacos de cor. Tudo passa pelo sRGB linear, sem cortar; quem pinta e que corta.
// Matrizes e brancos da propria especificacao.
export const SPACE_RGB = 0, SPACE_LINEAR = 1, SPACE_HSL = 2, SPACE_HWB = 3, SPACE_LAB = 4, SPACE_LCH = 5, SPACE_OKLAB = 6, SPACE_OKLCH = 7, SPACE_P3 = 8, SPACE_XYZ = 9, SPACE_XYZ50 = 10,
  SPACE_A98 = 11, SPACE_PROPHOTO = 12, SPACE_REC2020 = 13;

function times(m: number[], v: number[]): number[] {
  const x = v[0]!, y = v[1]!, z = v[2]!;
  return [m[0]! * x + m[1]! * y + m[2]! * z, m[3]! * x + m[4]! * y + m[5]! * z, m[6]! * x + m[7]! * y + m[8]! * z];
}
// Uma curva que vale igual para os dois lados do zero.
function mirrored(v: number, curve: (x: number) => number): number { return v < 0 ? -curve(-v) : curve(v); }
function each(v: number[], curve: (x: number) => number): number[] { return [mirrored(v[0]!, curve), mirrored(v[1]!, curve), mirrored(v[2]!, curve)]; }
function decode(x: number): number { return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
function encode(x: number): number { return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; }
function decodePhoto(x: number): number { return x <= 16 / 512 ? x / 16 : Math.pow(x, 1.8); }
function encodePhoto(x: number): number { return x < 1 / 512 ? x * 16 : Math.pow(x, 1 / 1.8); }
function decodeFilm(x: number): number { return x < 0.08124285829863151 ? x / 4.5 : Math.pow((x + 0.09929682680944) / 1.09929682680944, 1 / 0.45); }
function encodeFilm(x: number): number { return x < 0.018053968510807 ? x * 4.5 : 1.09929682680944 * Math.pow(x, 0.45) - 0.09929682680944; }
function root(x: number): number { return Math.pow(x, 1 / 3); }

const linearToXyz = [0.41239079926595934, 0.357584339383878, 0.1804807884018343, 0.21263900587151027, 0.715168678767756, 0.07219231536073371, 0.01933081871559182, 0.11919477979462598, 0.9505321522496607];
const xyzToLinear = [3.2409699419045226, -1.537383177570094, -0.4986107602930034, -0.9692436362808796, 1.8759675015077202, 0.04155505740717559, 0.05563007969699366, -0.20397695888897652, 1.0569715142428786];
const p3ToXyz = [0.4865709486482162, 0.26566769316909306, 0.1982172852343625, 0.2289745640697488, 0.6917385218365064, 0.079286914093745, 0, 0.04511338185890264, 1.043944368900976];
const xyzToP3 = [2.493496911941425, -0.9313836179191239, -0.40271078445071684, -0.8294889695615747, 1.7626640603183463, 0.023624685841943577, 0.03584583024378447, -0.07617238926804182, 0.9568845240076872];
const a98ToXyz = [0.5766690429101305, 0.1855582379065463, 0.1882286462349947, 0.29734497525053605, 0.6273635662554661, 0.07529145849399788, 0.02703136138641234, 0.07068885253582723, 0.9913375368376388];
const xyzToA98 = [2.0415879038107465, -0.5650069742788596, -0.34473135077832956, -0.9692436362808795, 1.8759675015077202, 0.04155505740717557, 0.013444280632031142, -0.11836239223101838, 1.0151749943912054];
const photoToXyz50 = [0.7977604896723027, 0.13518583717574031, 0.0313493495815248, 0.2880711282292934, 0.7118432178101014, 0.00008565396060525902, 0, 0, 0.8251046025104602];
const xyz50ToPhoto = [1.3457989731028281, -0.25558010007997534, -0.05110628506753401, -0.5446224939028347, 1.5082327413132781, 0.02053603239147973, 0, 0, 1.2119675456389454];
const filmToXyz = [0.6369580483012914, 0.14461690358620832, 0.1688809751641721, 0.2627002120112671, 0.6779980715188708, 0.05930171646986196, 0, 0.028072693049087428, 1.060985057710791];
const xyzToFilm = [1.7166511879712674, -0.35567078377639233, -0.25336628137365974, -0.6666843518324892, 1.6164812366349395, 0.01576854581391113, 0.017639857445310783, -0.042770613257808524, 0.9421031212354738];
const to50 = [1.0479297925449969, 0.022946870601609652, -0.05019226628920524, 0.02962780877005599, 0.9904344267538799, -0.017073799063418826, -0.009243040646204504, 0.015055191490298152, 0.7518742814281371];
const to65 = [0.955473421488075, -0.02309845494876471, 0.06325924320057072, -0.0283697093338637, 1.0099953980813041, 0.021041441191917323, 0.012314014864481998, -0.020507649298898964, 1.330365926242124];
const linearToCone = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005];
const coneToLinear = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965, -0.0041960863, -0.7034186147, 1.7076147010];
const coneToOk = [0.2104542553, 0.7936177850, -0.0040720468, 1.9779984951, -2.4285922050, 0.4505937099, 0.0259040371, 0.7827717662, -0.8086757660];
const okToCone = [1, 0.3963377774, 0.2158037573, 1, -0.1055613458, -0.0638541728, 1, -0.0894841775, -1.2914855480];
const WHITE_X = 0.3457 / 0.3585, WHITE_Z = (1 - 0.3457 - 0.3585) / 0.3585, EPSILON = 216 / 24389, KAPPA = 24389 / 27;

function polar(v: number[]): number[] {
  const chroma = Math.sqrt(v[1]! * v[1]! + v[2]! * v[2]!), hue = Math.atan2(v[2]!, v[1]!) * 180 / Math.PI;
  return [v[0]!, chroma, hue < 0 ? hue + 360 : hue];
}
function plain(v: number[]): number[] {
  const angle = v[2]! * Math.PI / 180;
  return [v[0]!, v[1]! * Math.cos(angle), v[1]! * Math.sin(angle)];
}
function labToXyz50(v: number[]): number[] {
  const fy = (v[0]! + 16) / 116, fx = v[1]! / 500 + fy, fz = fy - v[2]! / 200, x3 = fx * fx * fx, z3 = fz * fz * fz;
  return [(x3 > EPSILON ? x3 : (116 * fx - 16) / KAPPA) * WHITE_X, v[0]! > 8 ? fy * fy * fy : v[0]! / KAPPA, (z3 > EPSILON ? z3 : (116 * fz - 16) / KAPPA) * WHITE_Z];
}
function labCurve(x: number): number { return x > EPSILON ? root(x) : (KAPPA * x + 16) / 116; }
function xyz50ToLab(v: number[]): number[] {
  const x = labCurve(v[0]! / WHITE_X), y = labCurve(v[1]!), z = labCurve(v[2]! / WHITE_Z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function hslChannel(h: number, s: number, l: number, n: number): number {
  const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
}
function turned(h: number): number { return ((h % 360) + 360) % 360; }
function hslToRgb(v: number[]): number[] {
  const h = turned(v[0]!), s = v[1]! / 100, l = v[2]! / 100;
  return [hslChannel(h, s, l, 0), hslChannel(h, s, l, 8), hslChannel(h, s, l, 4)];
}
function rgbHue(v: number[], high: number, low: number): number {
  const r = v[0]!, g = v[1]!, b = v[2]!, d = high - low;
  if (d < 0.000001) return 0;
  if (high === r) return turned(((g - b) / d) * 60);
  return high === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
}
function rgbToHsl(v: number[]): number[] {
  const high = Math.max(v[0]!, Math.max(v[1]!, v[2]!)), low = Math.min(v[0]!, Math.min(v[1]!, v[2]!)), l = (high + low) / 2;
  const s = high - low < 0.000001 || l <= 0 || l >= 1 ? 0 : (high - l) / Math.min(l, 1 - l);
  return [rgbHue(v, high, low), s * 100, l * 100];
}
function rgbToHwb(v: number[]): number[] {
  const high = Math.max(v[0]!, Math.max(v[1]!, v[2]!)), low = Math.min(v[0]!, Math.min(v[1]!, v[2]!));
  return [rgbHue(v, high, low), low * 100, (1 - high) * 100];
}
function hwbToRgb(v: number[]): number[] {
  const white = v[1]! / 100, black = v[2]! / 100;
  if (white + black >= 1) { const gray = white / (white + black); return [gray, gray, gray]; }
  const pure = hslToRgb([v[0]!, 100, 50]), rest = 1 - white - black;
  return [pure[0]! * rest + white, pure[1]! * rest + white, pure[2]! * rest + white];
}

function toLinear(space: number, v: number[]): number[] {
  if (space === SPACE_LINEAR) return v;
  if (space === SPACE_RGB) return each(v, decode);
  if (space === SPACE_HSL) return each(hslToRgb(v), decode);
  if (space === SPACE_HWB) return each(hwbToRgb(v), decode);
  if (space === SPACE_LCH) return toLinear(SPACE_LAB, plain(v));
  if (space === SPACE_LAB) return toLinear(SPACE_XYZ50, labToXyz50(v));
  if (space === SPACE_OKLCH) return toLinear(SPACE_OKLAB, plain(v));
  if (space === SPACE_OKLAB) { const c = times(okToCone, v), l = c[0]!, m = c[1]!, s = c[2]!; return times(coneToLinear, [l * l * l, m * m * m, s * s * s]); }
  if (space === SPACE_P3) return times(xyzToLinear, times(p3ToXyz, each(v, decode)));
  if (space === SPACE_XYZ50) return times(xyzToLinear, times(to65, v));
  if (space === SPACE_A98) return times(xyzToLinear, times(a98ToXyz, each(v, (x) => Math.pow(x, 563 / 256))));
  if (space === SPACE_PROPHOTO) return toLinear(SPACE_XYZ50, times(photoToXyz50, each(v, decodePhoto)));
  if (space === SPACE_REC2020) return times(xyzToLinear, times(filmToXyz, each(v, decodeFilm)));
  return times(xyzToLinear, v);
}
function fromLinear(space: number, v: number[]): number[] {
  if (space === SPACE_LINEAR) return v;
  if (space === SPACE_RGB) return each(v, encode);
  if (space === SPACE_HSL) return rgbToHsl(each(v, encode));
  if (space === SPACE_HWB) return rgbToHwb(each(v, encode));
  if (space === SPACE_LCH) return polar(fromLinear(SPACE_LAB, v));
  if (space === SPACE_LAB) return xyz50ToLab(fromLinear(SPACE_XYZ50, v));
  if (space === SPACE_OKLCH) return polar(fromLinear(SPACE_OKLAB, v));
  if (space === SPACE_OKLAB) return times(coneToOk, each(times(linearToCone, v), root));
  const xyz = times(linearToXyz, v);
  if (space === SPACE_P3) return each(times(xyzToP3, xyz), encode);
  if (space === SPACE_XYZ50) return times(to50, xyz);
  if (space === SPACE_A98) return each(times(xyzToA98, xyz), (x) => Math.pow(x, 256 / 563));
  if (space === SPACE_PROPHOTO) return each(times(xyz50ToPhoto, times(to50, xyz)), encodePhoto);
  if (space === SPACE_REC2020) return each(times(xyzToFilm, xyz), encodeFilm);
  return xyz;
}
// Canais de um espaco para outro. sRGB vai de 0 a 1; hsl e hwb usam grau e porcentagem.
export function convertColor(from: number, to: number, v: number[]): number[] {
  if (from === to) return v;
  if (from === SPACE_RGB && to === SPACE_HSL) return rgbToHsl(v);
  if (from === SPACE_RGB && to === SPACE_HWB) return rgbToHwb(v);
  if (to === SPACE_RGB && from === SPACE_HSL) return hslToRgb(v);
  if (to === SPACE_RGB && from === SPACE_HWB) return hwbToRgb(v);
  return fromLinear(to, toLinear(from, v));
}
// O canal que e um angulo, ou -1.
export function hueChannel(space: number): number {
  return space === SPACE_HSL || space === SPACE_HWB ? 0 : space === SPACE_LCH || space === SPACE_OKLCH ? 2 : -1;
}
