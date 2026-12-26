// Quad texturizado com tint. Equivale ao programa "image".
struct ImageUniforms {
  tint: vec4f,
  screenSize: vec2f,
};

@group(0) @binding(0) var<uniform> u: ImageUniforms;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var texSampler: sampler;

struct VsOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@location(0) positionPx: vec2f, @location(1) uv: vec2f) -> VsOut {
  let ndc = vec2f((positionPx.x / u.screenSize.x) * 2.0 - 1.0,
                  -((positionPx.y / u.screenSize.y) * 2.0 - 1.0));
  var out: VsOut;
  out.position = vec4f(ndc, 0.0, 1.0);
  out.uv = uv;
  return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4f {
  let texel = textureSample(tex, texSampler, in.uv);
  return vec4f(texel.rgb * u.tint.rgb, texel.a * u.tint.a);
}
