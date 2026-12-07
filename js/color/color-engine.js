export const FILTER_PRESETS = {
  original: { label: "Gốc", exposure: 0, brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, hue: 0, sepia: 0 },
  cinematic: { label: "Điện ảnh", exposure: -0.05, brightness: -0.04, contrast: 0.22, saturation: -0.12, temperature: -0.08, tint: 0.04, hue: 0, sepia: 0.08 },
  warm: { label: "Ấm áp", exposure: 0.05, brightness: 0.04, contrast: 0.08, saturation: 0.14, temperature: 0.28, tint: 0.05, hue: 0, sepia: 0.12 },
  cool: { label: "Tông lạnh", exposure: 0, brightness: 0, contrast: 0.1, saturation: -0.05, temperature: -0.28, tint: -0.04, hue: 0, sepia: 0 },
  vintage: { label: "Cổ điển", exposure: -0.05, brightness: 0.02, contrast: -0.08, saturation: -0.25, temperature: 0.18, tint: 0.08, hue: 0, sepia: 0.35 },
  film: { label: "Phim nhựa", exposure: 0.02, brightness: -0.02, contrast: 0.26, saturation: -0.08, temperature: 0.08, tint: -0.03, hue: 0, sepia: 0.15 },
  bw: { label: "Đen trắng", exposure: 0, brightness: 0.02, contrast: 0.25, saturation: -1.0, temperature: 0, tint: 0, hue: 0, sepia: 0 },
  vivid: { label: "Rực rỡ", exposure: 0.08, brightness: 0.05, contrast: 0.18, saturation: 0.42, temperature: 0.05, tint: 0, hue: 0, sepia: 0 },
  soft: { label: "Dịu nhẹ", exposure: 0.08, brightness: 0.08, contrast: -0.16, saturation: -0.1, temperature: 0.04, tint: 0.02, hue: 0, sepia: 0.05 },
  contrast: { label: "Tương phản cao", exposure: 0, brightness: -0.02, contrast: 0.45, saturation: 0.08, temperature: 0, tint: 0, hue: 0, sepia: 0 },
};

export const DEFAULT_COLOR_ADJUSTMENT = {
  enabled: true,
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  hue: 0,
  filterPreset: "original",
  filterIntensity: 1,
};

export function mergeAdjustmentWithPreset(adj = {}) {
  const base = { ...DEFAULT_COLOR_ADJUSTMENT, ...adj };
  if (!base.enabled) return { ...DEFAULT_COLOR_ADJUSTMENT, enabled: false };

  const preset = FILTER_PRESETS[base.filterPreset] || FILTER_PRESETS.original;
  const k = Math.max(0, Math.min(1, Number.isFinite(base.filterIntensity) ? base.filterIntensity : 1));
  return {
    ...base,
    exposure: base.exposure + (preset.exposure || 0) * k,
    brightness: base.brightness + (preset.brightness || 0) * k,
    contrast: base.contrast + (preset.contrast || 0) * k,
    saturation: base.saturation + (preset.saturation || 0) * k,
    temperature: base.temperature + (preset.temperature || 0) * k,
    tint: base.tint + (preset.tint || 0) * k,
    hue: base.hue + (preset.hue || 0) * k,
    sepia: (preset.sepia || 0) * k,
  };
}

export function buildCssFilterString(adj = {}) {
  const eff = mergeAdjustmentWithPreset(adj);
  if (!eff.enabled) return "none";
  const brightness = Math.max(0.1, 1 + eff.brightness + eff.exposure * 0.5 + (eff.whites + eff.highlights) * 0.15);
  const contrast = Math.max(0.1, 1 + eff.contrast + (eff.blacks * -0.15));
  const saturate = Math.max(0, 1 + eff.saturation + eff.vibrance * 0.5);
  const hueDeg = Math.round(eff.hue * 180);
  const sepia = Math.max(0, Math.min(1, eff.sepia || 0));
  return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)}) hue-rotate(${hueDeg}deg) sepia(${sepia.toFixed(3)})`;
}

export class WebGLColorRenderer {
  constructor() {
    this.canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.contextLost = false;
    this.failed = false;
  }

  init() {
    if (!this.canvas || this.failed) return false;
    if (this.gl && !this.contextLost) return true;

    const gl = this.canvas.getContext("webgl2", { premultipliedAlpha: false }) ||
      this.canvas.getContext("webgl", { premultipliedAlpha: false });
    if (!gl) {
      this.failed = true;
      return false;
    }

    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.contextLost = false;
      this.program = null;
      this.init();
    });

    const vsSrc = `
      attribute vec2 a_pos;
      attribute vec2 a_uv;
      varying vec2 v_uv;
      void main() {
        v_uv = a_uv;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;
    const fsSrc = `
      precision mediump float;
      uniform sampler2D u_tex;
      uniform float u_exposure;
      uniform float u_brightness;
      uniform float u_contrast;
      uniform float u_saturation;
      uniform float u_temperature;
      uniform float u_tint;
      uniform float u_highlights;
      uniform float u_shadows;
      uniform float u_sepia;
      varying vec2 v_uv;
      void main() {
        vec4 col = texture2D(u_tex, v_uv);
        vec3 rgb = col.rgb;
        rgb *= pow(2.0, u_exposure);
        rgb += u_brightness;
        rgb = (rgb - 0.5) * (1.0 + u_contrast) + 0.5;
        float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
        rgb += u_shadows * (1.0 - lum) * 0.35;
        rgb += u_highlights * lum * 0.35;
        rgb = mix(vec3(lum), rgb, max(0.0, 1.0 + u_saturation));
        rgb.r += u_temperature * 0.14;
        rgb.b -= u_temperature * 0.14;
        rgb.g += u_tint * 0.12;
        if (u_sepia > 0.001) {
          vec3 sep = vec3(
            dot(rgb, vec3(0.393, 0.769, 0.189)),
            dot(rgb, vec3(0.349, 0.686, 0.168)),
            dot(rgb, vec3(0.272, 0.534, 0.131))
          );
          rgb = mix(rgb, sep, u_sepia);
        }
        gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), col.a);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) {
      this.failed = true;
      return false;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      this.failed = true;
      return false;
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), gl.STATIC_DRAW);
    const uvLoc = gl.getAttribLocation(prog, "a_uv");
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.gl = gl;
    this.program = prog;
    this.texture = tex;
    return true;
  }

  render(sourceEl, width, height, adjustment) {
    if (!this.init()) return null;
    const gl = this.gl;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;

    const eff = mergeAdjustmentWithPreset(adjustment);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl);
    } catch {
      return null;
    }

    const setU = (name, val) => gl.uniform1f(gl.getUniformLocation(this.program, name), val);
    setU("u_exposure", eff.exposure);
    setU("u_brightness", eff.brightness);
    setU("u_contrast", eff.contrast);
    setU("u_saturation", eff.saturation + eff.vibrance * 0.5);
    setU("u_temperature", eff.temperature);
    setU("u_tint", eff.tint);
    setU("u_highlights", eff.highlights);
    setU("u_shadows", eff.shadows);
    setU("u_sepia", eff.sepia || 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  destroy() {
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
    this.texture = null;
  }
}
