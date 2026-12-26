// Caixa com raio e borda: SDF de retangulo arredondado. Equivale ao programa
// "box" do backend GLES (gles.ts) e ao ntui_box_* do Metal em Swift.
struct BoxUniforms {
  rect: vec4f,
  fillColor: vec4f,
  borderColor: vec4f,
  screenSize: vec2f,
  radius: f32,
  borderWidth: f32,
};

@group(0) @binding(0) var<uniform> u: BoxUniforms;

struct VsOut {
  @builtin(position) position: vec4f,
  @location(0) positionPx: vec2f,
};

@vertex
fn vs_main(@location(0) unitPos: vec2f) -> VsOut {
  let positionPx = u.rect.xy + (unitPos * u.rect.zw);
  let ndc = vec2f((positionPx.x / u.screenSize.x) * 2.0 - 1.0,
                  -((positionPx.y / u.screenSize.y) * 2.0 - 1.0));
  var out: VsOut;
  out.position = vec4f(ndc, 0.0, 1.0);
  out.positionPx = positionPx;
  return out;
}

fn roundedRectSdf(p: vec2f, halfSize: vec2f, radius: f32) -> f32 {
  let q = abs(p) - (halfSize - vec2f(radius));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let size = max(u.rect.zw, vec2f(0.0));
  let halfSize = size * 0.5;
  let radius = clamp(u.radius, 0.0, min(halfSize.x, halfSize.y));
  let borderWidth = clamp(u.borderWidth, 0.0, min(halfSize.x, halfSize.y));
  let center = u.rect.xy + halfSize;
  let local = in.positionPx - center;
  let outer = roundedRectSdf(local, halfSize, radius);
  let outerAa = max(fwidth(outer), 1e-4);
  let outerAlpha = 1.0 - smoothstep(-outerAa * 0.5, outerAa * 0.5, outer);
  let innerHalf = max(halfSize - vec2f(borderWidth), vec2f(0.0));
  let innerRadius = max(radius - borderWidth, 0.0);
  let inner = roundedRectSdf(local, innerHalf, innerRadius);
  let innerAa = max(fwidth(inner), 1e-4);
  let innerShape = 1.0 - smoothstep(-innerAa * 0.5, innerAa * 0.5, inner);
  var innerAlpha = 0.0;
  if (borderWidth <= 0.0) {
    innerAlpha = 1.0;
  } else if (innerHalf.x > 0.0 && innerHalf.y > 0.0) {
    innerAlpha = innerShape;
  }
  var color = mix(u.borderColor, u.fillColor, innerAlpha);
  color.a = color.a * outerAlpha;
  if (outerAlpha <= 0.0) {
    discard;
  }
  return color;
}
