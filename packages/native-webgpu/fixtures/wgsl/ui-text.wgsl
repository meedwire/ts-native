// Quads de glifo amostrando o atlas A8 (canal R). Equivale ao programa "text".
struct TextUniforms {
  color: vec4f,
  screenSize: vec2f,
  offsetPx: vec2f,
};

@group(0) @binding(0) var<uniform> u: TextUniforms;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var atlasSampler: sampler;

struct VsOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@location(0) positionPx: vec2f, @location(1) uv: vec2f) -> VsOut {
  let p = positionPx + u.offsetPx;
  let ndc = vec2f((p.x / u.screenSize.x) * 2.0 - 1.0,
                  -((p.y / u.screenSize.y) * 2.0 - 1.0));
  var out: VsOut;
  out.position = vec4f(ndc, 0.0, 1.0);
  out.uv = uv;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  // A amostragem fica fora do `select`: textureSample exige fluxo uniforme.
  let sampled = textureSample(atlas, atlasSampler, in.uv).r;
  let alpha = select(sampled, 1.0, in.uv.x < -0.5);
  return vec4f(u.color.rgb, u.color.a * alpha);
}
