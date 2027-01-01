import type { ChromaBrushStroke } from '../../../../shared/types/index.d';
import type { ChromaAlgorithm, ChromaPickMode } from './aiVisualState';
import { getFrameSourceDimensions, getSegmentationMaskSnapshot } from './virtualBgBlurEngine';

export interface ChromaRenderParams {
  sourceId: string;
  frame: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outW: number;
  outH: number;
  algorithm: ChromaAlgorithm;
  pickMode: ChromaPickMode;
  samples: string[];
  similarity: number; // 1..100
  smoothness: number; // 0..100
  spillSuppression: number; // 0..100
  spillToggle: boolean;
  edgeShrink: number; // 0..100
  edgeSoftness: number; // 0..100
  blurContour: number; // 0..100
  temporalSmoothing: number; // 0..100
  hueRange: number;
  satRange: number;
  lightRange: number;
  debugMask: boolean;
  strokes?: ChromaBrushStroke[];
}

function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  return [0, 177 / 255, 64 / 255];
}

// ============================================================================
// Auto Background Shade Sampler (excludes MediaPipe person pixels)
// ============================================================================

let autoSamplerCanvas: HTMLCanvasElement | null = null;
let autoSamplerCtx: CanvasRenderingContext2D | null = null;
const AUTO_W = 64;
const AUTO_H = 36;
const AUTO_CACHE = new Map<string, { at: number; keys: Array<[number, number, number]> }>();

function detectAutoBackgroundKeys(
  sourceId: string,
  frame: CanvasImageSource,
  personMask: { width: number; height: number; floatBuf: Float32Array } | null,
  now: number
): Array<[number, number, number]> {
  const cached = AUTO_CACHE.get(sourceId);
  if (cached && now - cached.at < 250) {
    return cached.keys;
  }
  if (typeof document === 'undefined') return [[0, 0.7, 0.25]];
  if (!autoSamplerCanvas) {
    autoSamplerCanvas = document.createElement('canvas');
    autoSamplerCanvas.width = AUTO_W;
    autoSamplerCanvas.height = AUTO_H;
    autoSamplerCtx = autoSamplerCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!autoSamplerCtx) return [[0, 0.7, 0.25]];

  try {
    autoSamplerCtx.clearRect(0, 0, AUTO_W, AUTO_H);
    autoSamplerCtx.drawImage(frame, 0, 0, AUTO_W, AUTO_H);
    const data = autoSamplerCtx.getImageData(0, 0, AUTO_W, AUTO_H).data;

    const bgSamples: Array<{ r: number; g: number; b: number; y: number }> = [];
    for (let py = 0; py < AUTO_H; py++) {
      for (let px = 0; px < AUTO_W; px++) {
        // Exclude person pixels using MediaPipe segmentation when available
        if (personMask) {
          const mx = Math.min(personMask.width - 1, Math.floor((px / AUTO_W) * personMask.width));
          const my = Math.min(personMask.height - 1, Math.floor((py / AUTO_H) * personMask.height));
          const fg = personMask.floatBuf[my * personMask.width + mx];
          if (fg >= 0.22) continue;
        } else {
          // Fallback: sample outer border if person mask not ready yet
          if (py > AUTO_H * 0.18 && px > AUTO_W * 0.2 && px < AUTO_W * 0.8) continue;
        }
        const idx = (py * AUTO_W + px) * 4;
        const r = data[idx] / 255;
        const g = data[idx + 1] / 255;
        const b = data[idx + 2] / 255;
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        bgSamples.push({ r, g, b, y });
      }
    }

    if (bgSamples.length < 6) {
      return cached?.keys || [[0, 0.7, 0.25]];
    }

    // Sort by luminance and pick dark, medium, and bright background clusters (covers folds & shadows)
    bgSamples.sort((a, b) => a.y - b.y);
    const bucketAvg = (startFrac: number, endFrac: number): [number, number, number] => {
      const s = Math.floor(bgSamples.length * startFrac);
      const e = Math.max(s + 1, Math.floor(bgSamples.length * endFrac));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = s; i < e; i++) {
        sr += bgSamples[i].r;
        sg += bgSamples[i].g;
        sb += bgSamples[i].b;
      }
      const n = e - s;
      return [sr / n, sg / n, sb / n];
    };

    const keys: Array<[number, number, number]> = [
      bucketAvg(0.05, 0.28),
      bucketAvg(0.38, 0.62),
      bucketAvg(0.72, 0.95),
    ];
    AUTO_CACHE.set(sourceId, { at: now, keys });
    return keys;
  } catch {
    return cached?.keys || [[0, 0.7, 0.25]];
  }
}

// ============================================================================
// Correction Brush Mask Canvas Renderer (video-frame 0..1 coordinates)
// ============================================================================

const BRUSH_W = 320;
const BRUSH_H = 180;

class BrushMaskCache {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private lastRef: ChromaBrushStroke[] | undefined;
  private lastLen = -1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = BRUSH_W;
    this.canvas.height = BRUSH_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.resetNeutral();
  }

  private resetNeutral(): void {
    this.ctx.fillStyle = 'rgb(128,128,128)';
    this.ctx.fillRect(0, 0, BRUSH_W, BRUSH_H);
  }

  public sync(strokes?: ChromaBrushStroke[]): HTMLCanvasElement {
    const len = strokes?.length || 0;
    if (strokes === this.lastRef && len === this.lastLen) {
      return this.canvas;
    }
    this.lastRef = strokes;
    this.lastLen = len;
    this.resetNeutral();

    if (!strokes || strokes.length === 0) return this.canvas;

    for (const stroke of strokes) {
      if (!stroke.points || stroke.points.length === 0) continue;
      const radiusPx = Math.max(2, stroke.size * BRUSH_W * 0.5);
      const soft = Math.max(0.05, Math.min(0.95, stroke.softness / 100));
      const alpha = Math.max(0.05, Math.min(1, stroke.strength / 100));
      const val = stroke.mode === 'keep' ? 255 : stroke.mode === 'erase' ? 0 : 128;

      for (let i = 0; i < stroke.points.length; i++) {
        const pt = stroke.points[i];
        const prev = i > 0 ? stroke.points[i - 1] : pt;
        const x0 = prev.x * BRUSH_W;
        const y0 = prev.y * BRUSH_H;
        const x1 = pt.x * BRUSH_W;
        const y1 = pt.y * BRUSH_H;
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(1, Math.ceil(dist / Math.max(1.5, radiusPx * 0.3)));

        for (let s = 0; s <= steps; s++) {
          const t = steps === 1 ? 1 : s / steps;
          const cx = x0 + (x1 - x0) * t;
          const cy = y0 + (y1 - y0) * t;
          const innerR = radiusPx * (1 - soft * 0.85);
          const grad = this.ctx.createRadialGradient(cx, cy, Math.max(0, innerR), cx, cy, radiusPx);
          grad.addColorStop(0, `rgba(${val},${val},${val},${alpha})`);
          grad.addColorStop(1, `rgba(${val},${val},${val},0)`);
          this.ctx.fillStyle = grad;
          this.ctx.beginPath();
          this.ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
          this.ctx.fill();
        }
      }
    }

    return this.canvas;
  }
}

// ============================================================================
// WebGL2 Multi-Pass Chroma Key + Segmentation + Despill + Temporal Pipeline
// ============================================================================

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// Pass 1: Keying (pure Cb/Cr or HSL) + MediaPipe Person Protection + Brush Overrides
const CHROMA_ALPHA_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_videoTex;
uniform sampler2D u_personMask;
uniform sampler2D u_brushMask;
uniform vec4 u_cropRect;
uniform vec3 u_keyColors[6];
uniform int u_numKeys;
uniform int u_algorithm; // 0 = YUV, 1 = HSL
uniform float u_similarity;
uniform float u_smoothness;
uniform float u_hueRange;
uniform float u_satRange;
uniform float u_lightRange;

vec2 rgbToCbCr(vec3 c) {
  float cb = -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b;
  float cr =  0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
  return vec2(cb, cr);
}

float rgbLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 rgbToHsl(vec3 c) {
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  float l = 0.5 * (mx + mn);
  if (mx == mn) return vec3(0.0, 0.0, l);
  float d = mx - mn;
  float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
  float h = 0.0;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}

void main() {
  vec2 srcUv = clamp(u_cropRect.xy + v_uv * u_cropRect.zw, vec2(0.0), vec2(1.0));
  vec3 rgb = texture(u_videoTex, srcUv).rgb;
  float person = texture(u_personMask, srcUv).r;
  float brush = texture(u_brushMask, srcUv).r;

  float minDist = 10.0;

  if (u_algorithm == 0) {
    // Pure Cb/Cr distance (ignores Y brightness for saturated keys so shadows & folds are removed)
    vec2 pCbCr = rgbToCbCr(rgb);
    float pY = rgbLuma(rgb);
    for (int i = 0; i < 6; i++) {
      if (i >= u_numKeys) break;
      vec3 kc = u_keyColors[i];
      vec2 kCbCr = rgbToCbCr(kc);
      float kChromaMag = length(kCbCr);
      float chromaDist = length(pCbCr - kCbCr);
      float lumaWeight = kChromaMag < 0.06 ? 0.55 : 0.06;
      float d = length(vec2(chromaDist, (pY - rgbLuma(kc)) * lumaWeight));
      minDist = min(minDist, d);
    }
    float thresh = mix(0.03, 0.26, u_similarity);
    float soft = mix(0.015, 0.16, u_smoothness);
    minDist = smoothstep(thresh, thresh + soft, minDist);
  } else {
    vec3 pHsl = rgbToHsl(rgb);
    float hTol = max(0.03, u_hueRange * 0.25);
    float sTol = max(0.12, u_satRange * 0.85);
    float lTol = max(0.18, u_lightRange * 0.95);
    for (int i = 0; i < 6; i++) {
      if (i >= u_numKeys) break;
      vec3 kHsl = rgbToHsl(u_keyColors[i]);
      float dh = abs(pHsl.x - kHsl.x);
      if (dh > 0.5) dh = 1.0 - dh;
      float ds = abs(pHsl.y - kHsl.y);
      float dl = abs(pHsl.z - kHsl.z) * 0.35; // mostly ignore brightness folds
      float nd = max(dh / hTol, max(ds / sTol, dl / lTol));
      minDist = min(minDist, nd);
    }
    float soft = mix(0.08, 0.55, u_smoothness);
    minDist = smoothstep(1.0, 1.0 + soft, minDist);
  }

  float alpha = minDist;

  // Combine with MediaPipe person segmentation:
  // Protect confident person pixels (face, hair, body, white shirt, moving hands)
  float personProtect = smoothstep(0.46, 0.78, person);
  alpha = max(alpha, personProtect);

  // Confident background pixels where chroma is close are cleanly removed
  float confidentBg = 1.0 - smoothstep(0.12, 0.32, person);
  alpha = mix(alpha, min(alpha, minDist * 0.65), confidentBg);

  // Apply Correction Brush (0.5 = auto, >0.5 = Keep, <0.5 = Erase)
  if (brush > 0.53) {
    float keepAmt = clamp((brush - 0.5) * 2.0, 0.0, 1.0);
    alpha = mix(alpha, 1.0, keepAmt);
  } else if (brush < 0.47) {
    float eraseAmt = clamp((0.5 - brush) * 2.0, 0.0, 1.0);
    // Erase must never cut into the detected person
    eraseAmt *= (1.0 - smoothstep(0.42, 0.70, person));
    alpha = mix(alpha, 0.0, eraseAmt);
  }

  outColor = vec4(alpha, alpha, alpha, 1.0);
}`;

// Pass 2: Noise cleanup (despeckle) + Edge shrink + Edge softness + Temporal smoothing
const ALPHA_REFINE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_rawAlpha;
uniform sampler2D u_prevAlpha;
uniform vec2 u_texelSize;
uniform float u_shrink;
uniform float u_softness;
uniform float u_temporal;

void main() {
  // 3x3 neighborhood for despeckle & morphological shrink
  float minVal = 1.0;
  float avgVal = 0.0;
  int aboveHalf = 0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 uv = clamp(v_uv + vec2(float(dx), float(dy)) * u_texelSize, vec2(0.0), vec2(1.0));
      float a = texture(u_rawAlpha, uv).r;
      minVal = min(minVal, a);
      avgVal += a;
      if (a > 0.5) aboveHalf++;
    }
  }
  avgVal /= 9.0;

  float center = texture(u_rawAlpha, v_uv).r;
  // Noise cleanup: remove isolated 1-2px speckles in background
  if (center > 0.5 && aboveHalf <= 2) {
    center = avgVal;
  }

  // Edge shrink (0..1 -> erode inward)
  float shrunk = mix(center, minVal, u_shrink * 0.85);

  // Soft edge feather (9-tap Gaussian)
  float r = 0.5 + u_softness * 2.8;
  float fSum = 0.0;
  float wSum = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      float w = (dx == 0 && dy == 0) ? 4.0 : ((dx == 0 || dy == 0) ? 2.0 : 1.0);
      vec2 uv = clamp(v_uv + vec2(float(dx), float(dy)) * u_texelSize * r, vec2(0.0), vec2(1.0));
      float a = texture(u_rawAlpha, uv).r;
      fSum += mix(a, minVal, u_shrink * 0.5) * w;
      wSum += w;
    }
  }
  float feathered = mix(shrunk, fSum / wSum, clamp(0.25 + u_softness * 0.75, 0.0, 1.0));

  // Temporal smoothing across frames
  float prev = texture(u_prevAlpha, v_uv).r;
  float finalAlpha = mix(feathered, prev, u_temporal * 0.68);

  outColor = vec4(finalAlpha, finalAlpha, finalAlpha, 1.0);
}`;

// Pass 3: Luminance-preserving Despill + Output (Straight Alpha or Mask View)
const CHROMA_OUT_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_videoTex;
uniform sampler2D u_alphaTex;
uniform vec4 u_cropRect;
uniform vec3 u_primaryKey;
uniform float u_spill;
uniform int u_debugMask;

void main() {
  vec2 outUv = vec2(v_uv.x, 1.0 - v_uv.y);
  float alpha = texture(u_alphaTex, outUv).r;

  if (u_debugMask == 1) {
    outColor = vec4(vec3(alpha), 1.0);
    return;
  }

  vec2 srcUv = clamp(u_cropRect.xy + outUv * u_cropRect.zw, vec2(0.0), vec2(1.0));
  vec3 rgb = texture(u_videoTex, srcUv).rgb;

  if (u_spill > 0.01 && alpha > 0.005) {
    float origLuma = dot(rgb, vec3(0.299, 0.587, 0.114));
    bool isGreen = u_primaryKey.g >= u_primaryKey.r && u_primaryKey.g >= u_primaryKey.b;
    bool isBlue = u_primaryKey.b > u_primaryKey.r && u_primaryKey.b > u_primaryKey.g;
    if (isGreen) {
      float maxRB = max(rgb.r, rgb.b);
      if (rgb.g > maxRB) {
        rgb.g = mix(rgb.g, maxRB, u_spill * 0.9);
      }
    } else if (isBlue) {
      float maxRG = max(rgb.r, rgb.g);
      if (rgb.b > maxRG) {
        rgb.b = mix(rgb.b, maxRG, u_spill * 0.9);
      }
    }
    float newLuma = dot(rgb, vec3(0.299, 0.587, 0.114));
    rgb += vec3((origLuma - newLuma) * 0.45);
    rgb = clamp(rgb, 0.0, 1.0);
  }

  outColor = vec4(rgb, alpha);
}`;

class WebGLChromaPipeline {
  public canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private progAlpha: WebGLProgram;
  private progRefine: WebGLProgram;
  private progOut: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private videoTex: WebGLTexture;
  private personTex: WebGLTexture;
  private brushTex: WebGLTexture;
  private brushCache = new BrushMaskCache();

  private fboW = 0;
  private fboH = 0;
  private rawAlphaTex: WebGLTexture | null = null;
  private rawAlphaFbo: WebGLFramebuffer | null = null;
  private prevAlphaTex: WebGLTexture | null = null;
  private prevAlphaFbo: WebGLFramebuffer | null = null;
  private currAlphaTex: WebGLTexture | null = null;
  private currAlphaFbo: WebGLFramebuffer | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;

    this.progAlpha = this.linkProgram(VERT_SRC, CHROMA_ALPHA_FRAG);
    this.progRefine = this.linkProgram(VERT_SRC, ALPHA_REFINE_FRAG);
    this.progOut = this.linkProgram(VERT_SRC, CHROMA_OUT_FRAG);

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;

    this.videoTex = this.createTex();
    this.personTex = this.createTex();
    this.brushTex = this.createTex();
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'Chroma shader compile error');
    }
    return s;
  }

  private linkProgram(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const p = gl.createProgram()!;
    gl.attachShader(p, this.compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'Chroma program link error');
    }
    return p;
  }

  private createTex(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  private ensureTargets(w: number, h: number): void {
    if (this.fboW === w && this.fboH === h) return;
    const gl = this.gl;
    this.fboW = w;
    this.fboH = h;
    this.canvas.width = w;
    this.canvas.height = h;

    const setup = (oldT: WebGLTexture | null, oldF: WebGLFramebuffer | null) => {
      if (oldT) gl.deleteTexture(oldT);
      if (oldF) gl.deleteFramebuffer(oldF);
      const tex = this.createTex();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    };

    const r = setup(this.rawAlphaTex, this.rawAlphaFbo);
    this.rawAlphaTex = r.tex;
    this.rawAlphaFbo = r.fbo;

    const p = setup(this.prevAlphaTex, this.prevAlphaFbo);
    this.prevAlphaTex = p.tex;
    this.prevAlphaFbo = p.fbo;

    const c = setup(this.currAlphaTex, this.currAlphaFbo);
    this.currAlphaTex = c.tex;
    this.currAlphaFbo = c.fbo;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public render(params: ChromaRenderParams): boolean {
    const gl = this.gl;
    const { fw, fh } = getFrameSourceDimensions(params.frame);
    if (fw <= 0 || fh <= 0) return false;

    const now = performance.now();
    const personMask = getSegmentationMaskSnapshot(params.sourceId, params.frame, now);
    const keyList: Array<[number, number, number]> =
      params.pickMode === 'auto'
        ? detectAutoBackgroundKeys(params.sourceId, params.frame, personMask, now)
        : (params.samples.length > 0 ? params.samples : ['#00B140']).slice(0, 6).map(hexToRgbNorm);

    const renderW = Math.max(64, Math.min(1920, Math.round(params.outW)));
    const renderH = Math.max(64, Math.min(1080, Math.round(params.outH)));
    this.ensureTargets(renderW, renderH);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);

    // Upload video texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.frame as TexImageSource);

    // Upload MediaPipe person mask
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.personTex);
    if (personMask) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        personMask.width,
        personMask.height,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        personMask.data
      );
    } else {
      const zero = new Uint8Array([0]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, zero);
    }

    // Upload Correction Brush mask
    const brushCanvas = this.brushCache.sync(params.strokes);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.brushTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, brushCanvas);

    const cropX = params.sx / fw;
    const cropY = params.sy / fh;
    const cropW = params.sw / fw;
    const cropH = params.sh / fh;

    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, renderW, renderH);

    // Pass 1: Key + Person Protection + Brush
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rawAlphaFbo);
    gl.useProgram(this.progAlpha);
    gl.uniform1i(gl.getUniformLocation(this.progAlpha, 'u_videoTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progAlpha, 'u_personMask'), 1);
    gl.uniform1i(gl.getUniformLocation(this.progAlpha, 'u_brushMask'), 2);
    gl.uniform4f(gl.getUniformLocation(this.progAlpha, 'u_cropRect'), cropX, cropY, cropW, cropH);

    const flatKeys = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      const k = keyList[i] || keyList[0];
      flatKeys[i * 3] = k[0];
      flatKeys[i * 3 + 1] = k[1];
      flatKeys[i * 3 + 2] = k[2];
    }
    gl.uniform3fv(gl.getUniformLocation(this.progAlpha, 'u_keyColors'), flatKeys);
    gl.uniform1i(gl.getUniformLocation(this.progAlpha, 'u_numKeys'), Math.min(6, keyList.length));
    gl.uniform1i(gl.getUniformLocation(this.progAlpha, 'u_algorithm'), params.algorithm === 'hsl' ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.progAlpha, 'u_similarity'), params.similarity / 100);
    gl.uniform1f(gl.getUniformLocation(this.progAlpha, 'u_smoothness'), params.smoothness / 100);
    gl.uniform1f(gl.getUniformLocation(this.progAlpha, 'u_hueRange'), params.hueRange / 100);
    gl.uniform1f(gl.getUniformLocation(this.progAlpha, 'u_satRange'), params.satRange / 100);
    gl.uniform1f(gl.getUniformLocation(this.progAlpha, 'u_lightRange'), params.lightRange / 100);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 2: Noise cleanup + Edge shrink + Edge softness + Temporal smoothing
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.currAlphaFbo);
    gl.useProgram(this.progRefine);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.rawAlphaTex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.prevAlphaTex);
    gl.uniform1i(gl.getUniformLocation(this.progRefine, 'u_rawAlpha'), 3);
    gl.uniform1i(gl.getUniformLocation(this.progRefine, 'u_prevAlpha'), 4);
    gl.uniform2f(gl.getUniformLocation(this.progRefine, 'u_texelSize'), 1 / renderW, 1 / renderH);
    gl.uniform1f(gl.getUniformLocation(this.progRefine, 'u_shrink'), params.edgeShrink / 100);
    const combinedSoft = Math.min(1, (params.edgeSoftness + params.blurContour * 0.5) / 100);
    gl.uniform1f(gl.getUniformLocation(this.progRefine, 'u_softness'), combinedSoft);
    gl.uniform1f(gl.getUniformLocation(this.progRefine, 'u_temporal'), params.temporalSmoothing / 100);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Swap currAlpha <-> prevAlpha for next frame's temporal smoothing
    const tmpT = this.prevAlphaTex;
    const tmpF = this.prevAlphaFbo;
    this.prevAlphaTex = this.currAlphaTex;
    this.prevAlphaFbo = this.currAlphaFbo;
    this.currAlphaTex = tmpT;
    this.currAlphaFbo = tmpF;

    // Pass 3: Despill + Final Output / Mask View
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.progOut);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.prevAlphaTex);
    gl.uniform1i(gl.getUniformLocation(this.progOut, 'u_videoTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progOut, 'u_alphaTex'), 5);
    gl.uniform4f(gl.getUniformLocation(this.progOut, 'u_cropRect'), cropX, cropY, cropW, cropH);
    const pk = keyList[0];
    gl.uniform3f(gl.getUniformLocation(this.progOut, 'u_primaryKey'), pk[0], pk[1], pk[2]);
    const spillAmt = params.algorithm === 'hsl'
      ? (params.spillToggle ? 0.75 : 0)
      : params.spillSuppression / 100;
    gl.uniform1f(gl.getUniformLocation(this.progOut, 'u_spill'), spillAmt);
    gl.uniform1i(gl.getUniformLocation(this.progOut, 'u_debugMask'), params.debugMask ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    return true;
  }
}

let webglChroma: WebGLChromaPipeline | null = null;
let webglChromaFailed = false;
let lastChromaPipelineMode: 'webgl2' | 'cpu' = 'webgl2';

export function getChromaKeyPipelineMode(): 'webgl2' | 'cpu' {
  return lastChromaPipelineMode;
}

export function renderWebGLChromaKey(params: ChromaRenderParams): HTMLCanvasElement | null {
  if (webglChromaFailed) {
    lastChromaPipelineMode = 'cpu';
    return null;
  }
  try {
    if (!webglChroma) {
      webglChroma = new WebGLChromaPipeline();
    }
    const ok = webglChroma.render(params);
    if (ok) {
      lastChromaPipelineMode = 'webgl2';
      return webglChroma.canvas;
    }
    lastChromaPipelineMode = 'cpu';
    return null;
  } catch (err) {
    webglChromaFailed = true;
    lastChromaPipelineMode = 'cpu';
    console.warn('[ChromaKey] WebGL2 failed, using CPU fallback:', err);
    return null;
  }
}
