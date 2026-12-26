// The programs of the interface. Every shape on the screen is an instance of the same record and `fs_main` can draw them all, but it takes
// the GPU of a cheap phone more than twice the time of a program that does less. So what most of the screen is made of has its own:
// `fs_plain` for rects of one color, `fs_glyph` for text, `fs_box` for the usual box, `fs_layer` for the picture of a group and `fs_shadow`,
// that is drawn only around the box (`vs_ring`): all without a clip to test for each pixel. A large picture or gradient has corners only at
// its ends: `fs_main` draws those (`vs_ring`), and `fs_picture`, `fs_gradient` or `fs_fade` (two colors in a line)
// all that is between them (`vs_core`).
// `quadProgram` says which one draws what, and all of them give the pixel `fs_main` would.
// `box-tree/raster.ts` is the same in software, for the tests. The output has its color multiplied by alpha.
const PLACE_WGSL = `
// PLACE is where the page starts in what is drawn to: the system says where a fragment is from there. COLORS is a texel of the letters in color.
struct Globals { screen: vec2f, texel: vec2f, place: vec2f, colors: vec2f };
struct Space { clip: vec4f, round: vec4f, corners: vec4f, more: vec4f };
struct Matrix { turn: vec4f, move: vec4f, clip: vec4f };
struct Gradient { source: vec4f, shape: vec4f, info: vec4u, at: array<vec4f, 2>, colors: array<vec4u, 2> };
@group(0) @binding(0) var<uniform> globals: Globals;
@group(0) @binding(1) var<uniform> spaces: array<Space, 256>;
@group(0) @binding(2) var<uniform> matrices: array<Matrix, 128>;
@group(0) @binding(3) var<uniform> gradients: array<Gradient, 128>;
@group(1) @binding(0) var picture: texture_2d<f32>;
@group(1) @binding(1) var smooth_: sampler;

struct Varying {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) rect: vec4f,
  @location(3) @interpolate(flat) radii: vec4f,
  @location(4) @interpolate(flat) fill: vec4f,
  @location(5) @interpolate(flat) line: vec4f,
  @location(6) @interpolate(flat) edges: vec4f,
  @location(7) @interpolate(flat) bits: u32,
  @location(8) @interpolate(flat) sharp: f32,
};

// HOLE: the corner of the part in the middle that is drawn apart, or not at all: under a box nothing of its shadow shows, and between the
// corners of a picture or a gradient every pixel is whole.
fn placed(corner: vec2f, hole: bool, rect: vec4f, shape: vec4u, fill: vec4f, line: vec4f, edges: vec4u, bits: u32, shadow: vec4i) -> Varying {
  let kind = bits & 15u;
  let index = bits >> 16u;
  let more = spaces[index].more;
  let moved = more.x > 0.0;
  var out: Varying;
  var low = rect.xy;
  var high = rect.xy + rect.zw;
  out.rect = vec4f(low, high);
  out.fill = fill;
  out.line = line;
  out.edges = vec4f(edges);
  out.radii = vec4f(shape) / 16.0;
  out.sharp = 1.0;
  if (kind == 5u) {
    out.line = vec4f(shadow) / 8.0;
    if (((bits >> 4u) & 15u) == 0u) {
      let grow = vec2f(max(out.line.w, 0.0) + out.line.z + 2.0);
      low = low + out.line.xy - grow;
      high = high + out.line.xy + grow;
    }
  }
  if (kind == 2u) {
    // One side of a line around a box: no more than that side, with its corners.
    let k = select(1.0, rect.w / max(rect.z, 0.001), (bits & 256u) != 0u);
    let side = (bits >> 4u) & 15u;
    let r = out.radii;
    if (side == 0u) { high.y = min(high.y, low.y + ceil(max(out.edges.x, max(r.x, r.y) * k)) + 1.0); }
    else if (side == 1u) { low.x = max(low.x, high.x - ceil(max(out.edges.y, max(r.y, r.z))) - 1.0); }
    else if (side == 2u) { low.y = max(low.y, high.y - ceil(max(out.edges.z, max(r.z, r.w) * k)) - 1.0); }
    else { high.x = min(high.x, low.x + ceil(max(out.edges.w, max(r.w, r.x))) + 1.0); }
  }
  // The high bit of what the fragment gets: there is a clip to test for each pixel.
  var tested = 0u;
  if (spaces[index].round.z > spaces[index].round.x) { tested = 0x80000000u; }
  if (moved) {
    let matrix = matrices[u32(more.x)];
    out.sharp = matrix.move.z;
    if (kind != 3u && kind != 11u) {
      low = low - vec2f(1.0 / max(matrix.move.z, 0.001));
      high = high + vec2f(1.0 / max(matrix.move.z, 0.001));
    }
    out.at = mix(low, high, corner);
    out.position = vec4f(matrix.turn.xy * out.at.x + matrix.turn.zw * out.at.y + matrix.move.xy, 0.0, 1.0);
    tested = 0x80000000u;
  } else {
    let clip = spaces[index].clip;
    low = clamp(low, clip.xy, clip.zw);
    high = clamp(high, clip.xy, clip.zw);
    if (hole && kind != 5u) {
      let round = spaces[index].round;
      let corners = spaces[index].corners;
      let k = select(1.0, rect.w / max(rect.z, 0.001), (bits & 256u) != 0u);
      var from = vec2f(low.x, max(low.y, rect.y + max(out.radii.x, out.radii.y) * k));
      var to = vec2f(high.x, min(high.y, rect.y + rect.w - max(out.radii.z, out.radii.w) * k));
      if (tested != 0u) {
        from = max(from, vec2f(round.x, round.y + max(corners.x, corners.y)));
        to = min(to, vec2f(round.z, round.w - max(corners.z, corners.w)));
      }
      low = clamp(ceil(from), low, high);
      high = clamp(floor(to), low, high);
    } else if (hole) {
      let round = max(max(out.radii.x, out.radii.y), max(out.radii.z, out.radii.w));
      let inset = vec2f(round, select(round, round * rect.w / max(rect.z, 0.001), (bits & 256u) != 0u)) + vec2f(1.0);
      let middle = rect.xy + rect.zw * 0.5;
      let from = clamp(min(rect.xy + inset, middle), low, high);
      high = clamp(max(rect.xy + rect.zw - inset, middle), low, high);
      low = from;
    }
    out.at = mix(low, high, corner);
    out.position = vec4f(out.at, 0.0, 1.0);
  }
  out.bits = (bits & 0x7fffffffu) | tested;
  let part = (out.at - rect.xy) / max(rect.zw, vec2f(0.001));
  if (kind == 3u) {
    out.uv = mix(vec2f(shape.xy), vec2f(shape.zw), part) * globals.texel;
  } else if (kind == 11u) {
    out.uv = mix(vec2f(shape.xy), vec2f(shape.zw), part) * globals.colors;
  } else if (kind == 8u) {
    out.uv = out.at / globals.screen;
  } else if (kind == 4u) {
    // For fs_fade: how far a pixel is from the first color to the second, that changes evenly, and both.
    let i = (bits >> 9u) & 127u;
    let stops = gradients[i].at[0].xy;
    let along = dot(out.at - rect.xy - rect.zw * 0.5, gradients[i].shape.xy) * gradients[i].shape.z + 0.5;
    out.uv = vec2f((along - stops.x) / max(stops.y - stops.x, 0.000001), 0.0);
    out.line = times(bytes(gradients[i].colors[0].x));
    out.edges = times(bytes(gradients[i].colors[0].y));
  } else {
    out.uv = part;
  }
  out.position = vec4f(out.position.x / globals.screen.x * 2.0 - 1.0, 1.0 - out.position.y / globals.screen.y * 2.0, 0.0, 1.0);
  return out;
}
`;
const VERTICES_WGSL = `
@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4f, @location(1) shape: vec4u, @location(2) fill: vec4f, @location(3) line: vec4f,
  @location(4) edges: vec4u, @location(5) bits: u32, @location(6) shadow: vec4i) -> Varying {
  return placed(vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)), false, rect, shape, fill, line, edges, bits, shadow);
}
// Ten vertices: a corner outside and the same one of the hole, four times around and back to the first.
@vertex
fn vs_ring(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4f, @location(1) shape: vec4u, @location(2) fill: vec4f, @location(3) line: vec4f,
  @location(4) edges: vec4u, @location(5) bits: u32, @location(6) shadow: vec4i) -> Varying {
  let turn = (vertex >> 1u) & 3u;
  let corner = vec2f(select(0.0, 1.0, turn == 1u || turn == 2u), select(0.0, 1.0, turn >= 2u));
  return placed(corner, (vertex & 1u) == 1u, rect, shape, fill, line, edges, bits, shadow);
}
// What is in the hole of vs_ring.
@vertex
fn vs_core(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4f, @location(1) shape: vec4u, @location(2) fill: vec4f, @location(3) line: vec4f,
  @location(4) edges: vec4u, @location(5) bits: u32, @location(6) shadow: vec4i) -> Varying {
  return placed(vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)), true, rect, shape, fill, line, edges, bits, shadow);
}

`;
const BOX_WGSL = `fn cornerDistance(q: vec2f, r: vec2f) -> f32 {
  if (r.x <= 0.0 || r.y <= 0.0 || q.x <= 0.0 || q.y <= 0.0) { return -1000000.0; }
  if (r.x == r.y) { return length(q) - r.x; }
  let k0 = length(q / r);
  let k1 = length(q / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 0.000001);
}
// The distance to a box; x and y of the radii: top left, top right, bottom right, bottom left. Only the corner of the quarter the pixel is
// in could matter, unless a radius goes over the middle.
fn boxDistance(p: vec2f, box: vec4f, rx: vec4f, ry: vec4f) -> f32 {
  let q = max(box.xy - p, p - box.zw);
  var d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  if (d < -max(max(max(rx.x, rx.y), max(rx.z, rx.w)), max(max(ry.x, ry.y), max(ry.z, ry.w)))) { return d; }
  d = max(d, cornerDistance(vec2f(box.x + rx.x - p.x, box.y + ry.x - p.y), vec2f(rx.x, ry.x)));
  d = max(d, cornerDistance(vec2f(p.x - box.z + rx.y, box.y + ry.y - p.y), vec2f(rx.y, ry.y)));
  d = max(d, cornerDistance(vec2f(p.x - box.z + rx.z, p.y - box.w + ry.z), vec2f(rx.z, ry.z)));
  return max(d, cornerDistance(vec2f(box.x + rx.w - p.x, p.y - box.w + ry.w), vec2f(rx.w, ry.w)));
}
fn cover(d: f32, sharp: f32) -> f32 { return clamp(0.5 - d * sharp, 0.0, 1.0); }
`;
const LINES_WGSL = `fn lineDistance(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let along = b - a;
  return length(p - a - along * clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0));
}
// The marks of a dashed line LONG and WIDE: the length of one and from one to the next, so that a line that ends has one at both ends and one
// that goes around has them all alike. The proportions are those of Chrome.
fn marksOf(long: f32, wide: f32, dotted: bool, around: bool) -> vec2f {
  let mark = select(select(wide * 3.0, wide * 2.0, wide >= 3.0), wide, dotted);
  let gap = select(select(wide * 2.0, wide, wide >= 3.0), wide, dotted);
  if (!dotted && long <= mark * 2.0) { return vec2f(long, long * 2.0); }
  if (!around && long <= mark * 2.0 + gap) { let k = long / (mark * 2.0 + gap); return vec2f(mark, mark + gap) * k; }
  let open = select(1.0, 0.0, around);
  let few = max(floor((long + gap * open) / (mark + gap)), 1.0 + open);
  let wider = (long - few * mark) / (few - open);
  let closer = (long - (few + 1.0) * mark) / (few + 1.0 - open);
  return vec2f(mark, mark + select(closer, wider, closer <= 0.0 || abs(wider - gap) < abs(closer - gap)));
}
// How far P is along the middle of the line around BOX, clockwise from the end of the top left corner, and how long all of it is.
fn alongRing(p: vec2f, box: vec4f, rx: vec4f, ry: vec4f) -> vec2f {
  let arcs = (rx + ry) * 0.7853982;
  let sides = vec4f(box.z - box.x - rx.x - rx.y, box.w - box.y - ry.y - ry.z, box.z - box.x - rx.z - rx.w, box.w - box.y - ry.w - ry.x);
  let one = sides.x + arcs.y;
  let two = one + sides.y + arcs.z;
  let three = two + sides.z + arcs.w;
  let long = three + sides.w + arcs.x;
  let a = vec2f(box.x + rx.x - p.x, box.y + ry.x - p.y);
  let b = vec2f(p.x - box.z + rx.y, box.y + ry.y - p.y);
  let c = vec2f(p.x - box.z + rx.z, p.y - box.w + ry.z);
  let d = vec2f(box.x + rx.w - p.x, p.y - box.w + ry.w);
  let turn = 0.6366198;
  if (a.x > 0.0 && a.y > 0.0 && rx.x > 0.0) { return vec2f(long - arcs.x * atan2(a.x / rx.x, a.y / ry.x) * turn, long); }
  if (b.x > 0.0 && b.y > 0.0 && rx.y > 0.0) { return vec2f(sides.x + arcs.y * atan2(b.x / rx.y, b.y / ry.y) * turn, long); }
  if (c.x > 0.0 && c.y > 0.0 && rx.z > 0.0) { return vec2f(one + sides.y + arcs.z * atan2(c.y / ry.z, c.x / rx.z) * turn, long); }
  if (d.x > 0.0 && d.y > 0.0 && rx.w > 0.0) { return vec2f(two + sides.z + arcs.w * atan2(d.x / rx.w, d.y / ry.w) * turn, long); }
  let far = vec4f(p.y - box.y, box.z - p.x, box.w - p.y, p.x - box.x);
  let least = min(min(far.x, far.y), min(far.z, far.w));
  if (far.x == least) { return vec2f(p.x - box.x - rx.x, long); }
  if (far.y == least) { return vec2f(one + p.y - box.y - ry.y, long); }
  if (far.z == least) { return vec2f(two + box.z - rx.z - p.x, long); }
  return vec2f(three + box.w - ry.w - p.y, long);
}
// The distance to the nearest mark: AT along the line and ACROSS from its middle.
fn markDistance(at: f32, across: f32, wide: f32, marks: vec2f, dotted: bool) -> f32 {
  let round = dotted && wide > 3.0;
  let from = at - select(marks.x * 0.5, 0.0, round);
  let near = abs(from - floor(from / marks.y + 0.5) * marks.y);
  return select(near - marks.x * 0.5, length(vec2f(near, across)) - wide * 0.5, round);
}
fn softShadow(d: f32, blur: f32) -> f32 {
  let wide = max(blur, 0.5);
  let t = clamp((d + wide) / (2.0 * wide), 0.0, 1.0);
  return 1.0 - t * t * (3.0 - 2.0 * t);
}
`;
const COLORS_WGSL = `fn bytes(v: u32) -> vec4f { return vec4f(f32(v & 255u), f32((v >> 8u) & 255u), f32((v >> 16u) & 255u), f32(v >> 24u)) / 255.0; }
fn times(c: vec4f) -> vec4f { return vec4f(c.rgb * c.a, c.a); }
fn gradientColor(index: u32, p: vec2f, box: vec4f) -> vec4f {
  let shape = gradients[index].shape;
  var t = 0.0;
  if (gradients[index].info.x == 0u) {
    t = dot(p - (box.xy + box.zw) * 0.5, shape.xy) * shape.z + 0.5;
  } else if (gradients[index].info.x == 1u) {
    t = length((p - box.xy - shape.xy) * shape.zw);
  } else {
    let d = p - box.xy - shape.xy;
    t = fract(atan2(d.x, -d.y) / 6.2831853 - shape.z);
  }
  let last = i32(gradients[index].info.y) - 1;
  if (gradients[index].info.z != 0u) {
    let first = gradients[index].at[0].x;
    let long = gradients[index].at[last / 4][last % 4] - first;
    t = first + fract((t - first) / long + 0.00001) * long;
  }
  var from = 0;
  // A pixel exactly on a stop is past it, whatever the rounding of the GPU says.
  for (var i = 1; i <= last; i++) {
    if (t >= gradients[index].at[i / 4][i % 4] - 0.00001) { from = i; }
  }
  let to = min(from + 1, last);
  let a = gradients[index].at[from / 4][from % 4];
  let b = gradients[index].at[to / 4][to % 4];
  return mix(times(bytes(gradients[index].colors[from / 4][from % 4])), times(bytes(gradients[index].colors[to / 4][to % 4])), clamp((t - a) / max(b - a, 0.000001), 0.0, 1.0));
}
`;
// What a clip leaves of a pixel: A is how much of it there is.
const CLIP_WGSL = `  if ((in.bits & 0x80000000u) != 0u) {
    let space = spaces[(in.bits >> 16u) & 255u];
    let position = in.position.xy - globals.place;
    if (space.more.x > 0.0) {
      let outside = matrices[u32(space.more.x)].clip;
      if (in.at.x < space.clip.x || in.at.y < space.clip.y || in.at.x > space.clip.z || in.at.y > space.clip.w || position.x < outside.x
        || position.y < outside.y || position.x > outside.z || position.y > outside.w) { discard; }
    }
    if (space.round.z > space.round.x) {
      let still = space.more.y == 0.0;
      a = a * cover(boxDistance(select(in.at, position, still), space.round, space.corners, space.corners), select(in.sharp, 1.0, still));
    }
  }
`;
const PAINT_WGSL = `
@fragment
fn fs_main(in: Varying) -> @location(0) vec4f {
  let kind = in.bits & 15u;
  var color = in.fill;
  var a = in.fill.a;
  if (kind == 3u) {
    a = a * textureSampleLevel(picture, smooth_, in.uv, 0.0).r;
  } else if (kind != 0u) {
    let p = in.at;
    let size = in.rect.zw - in.rect.xy;
    var ry = in.radii;
    if ((in.bits & 256u) != 0u) { ry = in.radii * size.y / max(size.x, 0.001); }
    if (kind == 8u || kind == 11u) {
      let layer = textureSampleLevel(picture, smooth_, in.uv, 0.0);
      color = vec4f(layer.rgb / max(layer.a, 0.0001), 1.0);
      a = a * layer.a;
    } else if (kind == 7u) {
      let line = min(lineDistance(in.uv * size, vec2f(0.24, 0.52) * size, vec2f(0.42, 0.72) * size), lineDistance(in.uv * size, vec2f(0.42, 0.72) * size, vec2f(0.77, 0.29) * size));
      a = a * cover(line - min(size.x, size.y) * 0.085, in.sharp);
    } else if (kind == 5u) {
      let inside = ((in.bits >> 4u) & 15u) != 0u;
      let spread = select(in.line.w, -in.line.w, inside);
      let own = cover(boxDistance(p, in.rect, in.radii, ry), in.sharp);
      let radii = select(vec4f(0.0), max(in.radii + vec4f(spread), vec4f(0.0)), in.radii > vec4f(0.0));
      let soft = softShadow(boxDistance(p - in.line.xy, in.rect + vec4f(-spread, -spread, spread, spread), radii, radii), in.line.z);
      a = a * select(soft * (1.0 - own), (1.0 - soft) * own, inside);
    } else if (kind == 9u) {
      let dotted = (in.bits & 512u) != 0u;
      if ((in.bits & 1024u) != 0u) {
        let flat = ((in.bits >> 4u) & 1u) == 0u;
        // What is not painted of its two ends is in the radii.
        let long = select(size.y, size.x, flat) + in.radii.x + in.radii.y;
        let wide = select(size.x, size.y, flat);
        let from = p - in.rect.xy;
        let at = select(from.y, from.x, flat) + in.radii.x - select(0.0, wide * 0.5, dotted && wide > 3.0);
        let marks = marksOf(long, wide, dotted, false);
        if (dotted && wide <= 3.0) {
          // Square dots, each on whole pixels.
          let past = at - floor(floor(at / marks.y) * marks.y + 0.5);
          a = in.line.a * select(0.0, 1.0, past >= 0.0 && past < marks.x);
        } else {
          a = in.line.a * cover(markDistance(at, select(from.x, from.y, flat) - wide * 0.5, wide, marks, dotted), in.sharp);
        }
      } else {
        let e = in.edges;
        let wide = max(max(e.x, e.y), max(e.z, e.w));
        let half = e * 0.5;
        let middle = in.rect + vec4f(half.w, half.x, -half.y, -half.z);
        let mx = max(in.radii - vec4f(half.w, half.y, half.y, half.w), vec4f(0.0));
        let my = max(ry - vec4f(half.x, half.x, half.z, half.z), vec4f(0.0));
        let along = alongRing(p, middle, mx, my);
        let across = boxDistance(p, middle, mx, my);
        a = in.line.a * cover(max(markDistance(along.x, across, wide, marksOf(along.y, wide, dotted, true), dotted), abs(across) - wide * 0.5), in.sharp);
      }
      color = in.line;
    } else {
      let outer = cover(boxDistance(p, in.rect, in.radii, ry), in.sharp);
      let e = in.edges;
      if (kind == 4u) {
        let mixed = gradientColor((in.bits >> 9u) & 127u, p, in.rect);
        color = vec4f(mixed.rgb / max(mixed.a, 0.0001), 1.0);
        a = a * mixed.a * outer;
      } else if (kind == 6u) {
        let texel = textureSampleLevel(picture, smooth_, in.uv, 0.0);
        color = texel;
        a = a * texel.a * outer;
      } else {
        let inner = cover(boxDistance(p, in.rect + vec4f(e.w, e.x, -e.y, -e.z), in.radii - vec4f(e.w, e.y, e.y, e.w), ry - vec4f(e.x, e.x, e.z, e.z)), in.sharp);
        if (kind == 2u) {
          // Each side is drawn apart, and a pixel of a corner may be as far from two of them: rounded, all decide the same.
          let far = round(select(vec4f(1000000000.0), vec4f(p.y - in.rect.y, in.rect.z - p.x, in.rect.w - p.y, p.x - in.rect.x) / max(e, vec4f(0.001)), e > vec4f(0.0)) * 256.0) / 256.0;
          let least = min(min(far.x, far.y), min(far.z, far.w));
          var side = 3u;
          if (far.x == least) { side = 0u; } else if (far.y == least) { side = 1u; } else if (far.z == least) { side = 2u; }
          if (side != ((in.bits >> 4u) & 15u)) { discard; }
          color = in.line;
          a = in.line.a * max(outer - inner, 0.0);
        } else if (e.x + e.y + e.z + e.w > 0.0) {
          // The line is what is left of the box: on the edge of a side without one there is none.
          let sum = mix(times(in.line), times(in.fill), min(inner / max(outer, 0.0001), 1.0));
          color = vec4f(sum.rgb / max(sum.a, 0.0001), 1.0);
          a = sum.a * outer;
        } else {
          a = a * outer;
        }
      }
    }
  }
`;
const PROGRAMS_WGSL = `  if (a <= 0.0) { discard; }
  return vec4f(color.rgb * a, a);
}

@fragment
fn fs_plain(in: Varying) -> @location(0) vec4f { return vec4f(in.fill.rgb * in.fill.a, in.fill.a); }
@fragment
fn fs_glyph(in: Varying) -> @location(0) vec4f {
  let a = in.fill.a * textureSampleLevel(picture, smooth_, in.uv, 0.0).r;
  return vec4f(in.fill.rgb * a, a);
}
@fragment
fn fs_layer(in: Varying) -> @location(0) vec4f { return textureSampleLevel(picture, smooth_, in.uv, 0.0) * in.fill.a; }
@fragment
fn fs_picture(in: Varying) -> @location(0) vec4f {
  let texel = textureSampleLevel(picture, smooth_, in.uv, 0.0);
  let a = texel.a * in.fill.a;
  return vec4f(texel.rgb * a, a);
}
@fragment
fn fs_gradient(in: Varying) -> @location(0) vec4f { return gradientColor((in.bits >> 9u) & 127u, in.at, in.rect) * in.fill.a; }
// Two colors in a line.
@fragment
fn fs_fade(in: Varying) -> @location(0) vec4f { return mix(in.line, in.edges, clamp(in.uv.x, 0.0, 1.0)) * in.fill.a; }
@fragment
fn fs_shadow(in: Varying) -> @location(0) vec4f {
  let size = in.rect.zw - in.rect.xy;
  let ry = select(in.radii, in.radii * size.y / max(size.x, 0.001), (in.bits & 256u) != 0u);
  let spread = in.line.w;
  let radii = select(vec4f(0.0), max(in.radii + vec4f(spread), vec4f(0.0)), in.radii > vec4f(0.0));
  let soft = softShadow(boxDistance(in.at - in.line.xy, in.rect + vec4f(-spread, -spread, spread, spread), radii, radii), in.line.z);
  let a = in.fill.a * soft * (1.0 - cover(boxDistance(in.at, in.rect, in.radii, ry), in.sharp));
  return vec4f(in.fill.rgb * a, a);
}
// A box with round corners none of which goes over the middle, and a border as wide on all the sides that have one.
@fragment
fn fs_box(in: Varying) -> @location(0) vec4f {
  let from = in.at - in.rect.xy;
  let to = in.rect.zw - in.at;
  let side = select(in.radii.xw, in.radii.yz, from.x > to.x);
  let high = from.y < side.x;
  let r = select(side.y, side.x, high);
  let q = vec2f(r) - vec2f(min(from.x, to.x), select(to.y, from.y, high));
  let turned = q.x > 0.0 && q.y > 0.0;
  let corner = r - length(q);
  let outer = select(min(min(from.x, to.x), min(from.y, to.y)), corner, turned);
  let far = vec4f(from.y, to.x, to.y, from.x) + select(vec4f(100000.0), vec4f(0.0), in.edges > vec4f(0.0));
  let wide = max(max(in.edges.x, in.edges.y), max(in.edges.z, in.edges.w));
  let inner = clamp(select(min(min(far.x, far.y), min(far.z, far.w)), corner, turned && wide > 0.0) - wide + 0.5, 0.0, 1.0);
  return mix(times(in.line), times(in.fill), inner) * clamp(outer + 0.5, 0.0, 1.0);
}
`;
export const QUAD_WGSL = PLACE_WGSL + VERTICES_WGSL + BOX_WGSL + LINES_WGSL + COLORS_WGSL + PAINT_WGSL + CLIP_WGSL + PROGRAMS_WGSL;

// The programs of the filters: a module of its own, that a page without them never makes. Two of them put a quad on the screen: `fs_patch` the
// picture of a patch, and `fs_tint` a picture or a gradient, both through a matrix of colors. The others go from one texture to another, over
// all of what is wanted of it: `quad-filters.ts` says in which order. The colors are multiplied by alpha everywhere.
export const FILTER_WGSL = PLACE_WGSL + BOX_WGSL + COLORS_WGSL + `
// PART: where the texture starts on the screen, and how much of it a pixel is. BOUNDS: the middles of its first and last texels.
struct Seen {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) rect: vec4f,
  @location(3) @interpolate(flat) radii: vec4f,
  @location(4) @interpolate(flat) alpha: f32,
  @location(5) @interpolate(flat) bits: u32,
  @location(6) @interpolate(flat) sharp: f32,
  @location(7) @interpolate(flat) part: vec4f,
  @location(8) @interpolate(flat) bounds: vec4f,
  @location(9) @interpolate(flat) red: vec4f,
  @location(10) @interpolate(flat) green: vec4f,
  @location(11) @interpolate(flat) blue: vec4f,
  @location(12) @interpolate(flat) less: f32,
};
@vertex
fn vs_seen(@builtin(vertex_index) vertex: u32, @location(0) rect: vec4f, @location(1) shape: vec4u, @location(2) fill: vec4f, @location(3) line: vec4f,
  @location(4) edges: vec4u, @location(5) bits: u32, @location(6) shadow: vec4i, @location(7) part: vec4f, @location(8) bounds: vec4f,
  @location(9) red: vec4f, @location(10) green: vec4f, @location(11) blue: vec4f, @location(12) less: f32) -> Seen {
  let quad = placed(vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)), false, rect, shape, fill, line, edges, bits, shadow);
  var out: Seen;
  out.position = quad.position;
  out.at = quad.at;
  out.uv = quad.uv;
  out.rect = quad.rect;
  out.radii = quad.radii;
  out.alpha = fill.a;
  out.bits = quad.bits;
  out.sharp = quad.sharp;
  out.part = part;
  out.bounds = bounds;
  out.red = red;
  out.green = green;
  out.blue = blue;
  out.less = less;
  return out;
}
fn recolored(c: vec4f, red: vec4f, green: vec4f, blue: vec4f, less: f32) -> vec4f {
  return vec4f(clamp(vec3f(dot(red, c), dot(green, c), dot(blue, c)), vec3f(0.0), vec3f(c.a)), c.a) * less;
}
@fragment
fn fs_patch(in: Seen) -> @location(0) vec4f {
  let uv = (in.position.xy - globals.place - in.part.xy) * in.part.zw;
  let end = in.bounds.zw + in.bounds.xy;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > end.x || uv.y > end.y) { discard; }
  var a = in.alpha;
  // What is behind a box has its corners.
  if ((in.bits & 16u) != 0u) {
    let size = in.rect.zw - in.rect.xy;
    let ry = select(in.radii, in.radii * size.y / max(size.x, 0.001), (in.bits & 256u) != 0u);
    a = a * cover(boxDistance(in.at, in.rect, in.radii, ry), in.sharp);
  }
` + CLIP_WGSL + `  return recolored(textureSampleLevel(picture, smooth_, clamp(uv, in.bounds.xy, in.bounds.zw), 0.0), in.red, in.green, in.blue, in.less) * a;
}
@fragment
fn fs_tint(in: Seen) -> @location(0) vec4f {
  let size = in.rect.zw - in.rect.xy;
  let ry = select(in.radii, in.radii * size.y / max(size.x, 0.001), (in.bits & 256u) != 0u);
  var a = in.alpha * cover(boxDistance(in.at, in.rect, in.radii, ry), in.sharp);
` + CLIP_WGSL + `  var color = vec4f(0.0);
  if ((in.bits & 15u) == 4u) { color = gradientColor((in.bits >> 9u) & 127u, in.at, in.rect); } else { color = times(textureSampleLevel(picture, smooth_, in.uv, 0.0)); }
  return recolored(color, in.red, in.green, in.blue, in.less) * a;
}

// SPAN: how many texels of what is read the pass goes over, and the size of one. MOST: where what is read ends, and how far it is moved.
struct Pass {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) texel: vec2f,
  @location(2) @interpolate(flat) most: vec4f,
  @location(3) @interpolate(flat) one: vec4f,
  @location(4) @interpolate(flat) two: vec4f,
  @location(5) @interpolate(flat) three: vec4f,
  @location(6) @interpolate(flat) four: vec4f,
};
@vertex
fn vs_pass(@builtin(vertex_index) vertex: u32, @location(0) span: vec4f, @location(1) most: vec4f, @location(2) one: vec4f, @location(3) two: vec4f,
  @location(4) three: vec4f, @location(5) four: vec4f) -> Pass {
  let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u));
  var out: Pass;
  out.position = vec4f(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0);
  out.at = corner * span.xy;
  out.texel = span.zw;
  out.most = most;
  out.one = one;
  out.two = two;
  out.three = three;
  out.four = four;
  return out;
}
// As in a mirror at each edge.
fn folded(p: vec2f, size: vec2f) -> vec2f {
  let turn = p - floor(p / (size * 2.0)) * size * 2.0;
  return clamp(size - abs(turn - size), vec2f(0.5), max(ceil(size) - 0.5, vec2f(0.5)));
}
fn read(p: vec2f, texel: vec2f) -> vec4f { return textureSampleLevel(picture, smooth_, p * texel, 0.0); }
// A picture two or four times smaller: each texel is the average of those it was.
@fragment
fn fs_reduce(in: Pass) -> @location(0) vec4f {
  let o = in.one.xy;
  let p = vec2f(o.x, -o.y);
  let size = in.most.xy;
  return (read(folded(in.at + o, size), in.texel) + read(folded(in.at - o, size), in.texel) + read(folded(in.at + p, size), in.texel) + read(folded(in.at - p, size), in.texel)) * 0.25;
}
// The middle and six pairs of reads, each between two texels: how far and how much. FOUR: which way, and how much of the middle.
@fragment
fn fs_blur(in: Pass) -> @location(0) vec4f {
  let way = in.four.xy * in.texel;
  let uv = in.at * in.texel;
  var sum = textureSampleLevel(picture, smooth_, uv, 0.0) * in.four.z;
  sum = sum + (textureSampleLevel(picture, smooth_, uv + way * in.one.x, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.one.x, 0.0)) * in.one.y;
  sum = sum + (textureSampleLevel(picture, smooth_, uv + way * in.one.z, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.one.z, 0.0)) * in.one.w;
  sum = sum + (textureSampleLevel(picture, smooth_, uv + way * in.two.x, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.two.x, 0.0)) * in.two.y;
  sum = sum + (textureSampleLevel(picture, smooth_, uv + way * in.two.z, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.two.z, 0.0)) * in.two.w;
  sum = sum + (textureSampleLevel(picture, smooth_, uv + way * in.three.x, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.three.x, 0.0)) * in.three.y;
  return sum + (textureSampleLevel(picture, smooth_, uv + way * in.three.z, 0.0) + textureSampleLevel(picture, smooth_, uv - way * in.three.z, 0.0)) * in.three.w;
}
@fragment
fn fs_mirror(in: Pass) -> @location(0) vec4f {
  let way = in.four.xy;
  let size = in.most.xy;
  let t = in.texel;
  let p = in.at;
  var sum = read(folded(p, size), t) * in.four.z;
  sum = sum + (read(folded(p + way * in.one.x, size), t) + read(folded(p - way * in.one.x, size), t)) * in.one.y;
  sum = sum + (read(folded(p + way * in.one.z, size), t) + read(folded(p - way * in.one.z, size), t)) * in.one.w;
  sum = sum + (read(folded(p + way * in.two.x, size), t) + read(folded(p - way * in.two.x, size), t)) * in.two.y;
  sum = sum + (read(folded(p + way * in.two.z, size), t) + read(folded(p - way * in.two.z, size), t)) * in.two.w;
  sum = sum + (read(folded(p + way * in.three.x, size), t) + read(folded(p - way * in.three.x, size), t)) * in.three.y;
  return sum + (read(folded(p + way * in.three.z, size), t) + read(folded(p - way * in.three.z, size), t)) * in.three.w;
}
// The colors through a matrix, that is the first three; FOUR.x is what is left of the alpha.
@fragment
fn fs_recolor(in: Pass) -> @location(0) vec4f { return recolored(read(in.at, in.texel), in.one, in.two, in.three, in.four.x); }
// The shadow of what there is, moved, in the color ONE.
@fragment
fn fs_cast(in: Pass) -> @location(0) vec4f {
  let p = in.at - in.most.zw;
  if (p.x < 0.0 || p.y < 0.0 || p.x > in.most.x || p.y > in.most.y) { discard; }
  return in.one * read(p, in.texel).a;
}
@fragment
fn fs_over(in: Pass) -> @location(0) vec4f { return read(in.at, in.texel); }
`;
