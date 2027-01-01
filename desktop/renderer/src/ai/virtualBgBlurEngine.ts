import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface BlurRenderParams {
  sourceId: string;
  frame: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outW: number;
  outH: number;
  blurAmount: number; // 0..100
  edgeFeather: number; // 0..100
  edgeRefinement: boolean;
  debugMask: boolean;
}

interface TemporalMaskState {
  width: number;
  height: number;
  data: Uint8Array;
  floatBuf: Float32Array;
  lastSegmentedAt: number;
  lastVideoTime: number;
  personRatio: number;
  noPersonFrames: number;
}

const TEMPORAL_MASKS = new Map<string, TemporalMaskState>();
const PERSON_MIN_RATIO = 0.005;
const NO_PERSON_FRAME_THRESHOLD = 10;
const NO_PERSON_MESSAGE = 'No person detected — check lighting or camera framing.';

export function shouldSkipSegmentationFrame(
  lastVideoTime: number,
  currentVideoTime: number,
  personRatio: number
): boolean {
  if (currentVideoTime <= 0) return false;
  if (personRatio < PERSON_MIN_RATIO) return false;
  return lastVideoTime === currentVideoTime;
}

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;
let segmenterInstance: ImageSegmenter | null = null;
let segmenterFailed = false;
let lastVbgError: string | null = null;
let lastGlobalSegTimestamp = 0;

function setVbgError(msg: string | null): void {
  if (lastVbgError === msg) return;
  lastVbgError = msg;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mystudio-vbg-error', { detail: msg }));
  }
}

export function getVirtualBgStatus(): {
  ready: boolean;
  error: string | null;
  personDetected: boolean;
  personRatio: number;
} {
  let anyProcessed = false;
  let maxRatio = 0;
  let anyNoPerson = false;
  for (const s of TEMPORAL_MASKS.values()) {
    anyProcessed = true;
    if (s.personRatio > maxRatio) maxRatio = s.personRatio;
    if (s.noPersonFrames >= NO_PERSON_FRAME_THRESHOLD) anyNoPerson = true;
  }
  const personDetected = !anyProcessed || !anyNoPerson || maxRatio >= PERSON_MIN_RATIO;
  return {
    ready: Boolean(segmenterInstance) && !webglFailed,
    error: lastVbgError || (personDetected ? null : NO_PERSON_MESSAGE),
    personDetected,
    personRatio: maxRatio,
  };
}

export function retryVirtualBgSegmenter(): void {
  segmenterFailed = false;
  segmenterPromise = null;
  webglFailed = false;
  setVbgError(null);
  void ensureSegmenter();
}

async function ensureSegmenter(): Promise<ImageSegmenter | null> {
  if (segmenterInstance) return segmenterInstance;
  if (segmenterFailed) return null;
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const wasmBases = [
        './mediapipe/wasm',
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
      ];
      const modelPaths = [
        './mediapipe/selfie_multiclass_256x256.tflite',
        'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
      ];

      for (const wasmBase of wasmBases) {
        try {
          const vision = await FilesetResolver.forVisionTasks(wasmBase);
          for (const modelPath of modelPaths) {
            for (const delegate of ['GPU', 'CPU'] as const) {
              try {
                const seg = await ImageSegmenter.createFromOptions(vision, {
                  baseOptions: {
                    modelAssetPath: modelPath,
                    delegate,
                  },
                  runningMode: 'VIDEO',
                  outputCategoryMask: false,
                  outputConfidenceMasks: true,
                });
                segmenterInstance = seg;
                setVbgError(null);
                return seg;
              } catch {
                // Try next delegate / model path
              }
            }
          }
        } catch {
          // Try next wasm base
        }
      }
      segmenterFailed = true;
      setVbgError('Person segmentation model failed to load. Check files or retry.');
      return null;
    })();
  }
  return segmenterPromise;
}

export function getSegmentationMaskSnapshot(
  sourceId: string,
  frame: CanvasImageSource,
  now: number
): { width: number; height: number; data: Uint8Array; floatBuf: Float32Array } | null {
  return updateSegmentationMask(sourceId, frame, now);
}

export function getFrameSourceDimensions(frame: CanvasImageSource): { fw: number; fh: number } {
  return getSourceDimensions(frame);
}

// Kick off lazy warm-up when first requested
export function warmupVirtualBgSegmenter(): void {
  void ensureSegmenter();
}

export interface PersonBounds {
  cx: number;
  cy: number;
  widthNorm: number;
  heightNorm: number;
}

export function getPersonBoundingBox(
  sourceId: string,
  frame: CanvasImageSource,
  now: number
): PersonBounds | null {
  const mask = updateSegmentationMask(sourceId, frame, now);
  if (!mask) return null;

  const { width, height, floatBuf } = mask;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;

  // Stride by 2 for fast O(16k) scan
  for (let y = 0; y < height; y += 2) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 2) {
      if (floatBuf[rowOff + x] > 0.5) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        count++;
      }
    }
  }

  if (count < 24 || maxX <= minX || maxY <= minY) return null;

  const widthNorm = (maxX - minX) / width;
  const heightNorm = (maxY - minY) / height;
  const cx = (minX + maxX) / (2 * width);
  // Slight upward bias so head gets comfortable headroom
  const cy = minY / height + heightNorm * 0.44;
  return { cx, cy, widthNorm, heightNorm };
}

function getSourceDimensions(frame: CanvasImageSource): { fw: number; fh: number } {
  const anyFrame = frame as any;
  const fw = anyFrame.videoWidth || anyFrame.naturalWidth || anyFrame.width || 0;
  const fh = anyFrame.videoHeight || anyFrame.naturalHeight || anyFrame.height || 0;
  return { fw, fh };
}

function updateSegmentationMask(sourceId: string, frame: CanvasImageSource, now: number): TemporalMaskState | null {
  const seg = segmenterInstance;
  if (!seg) {
    void ensureSegmenter();
    return TEMPORAL_MASKS.get(sourceId) || null;
  }

  let state = TEMPORAL_MASKS.get(sourceId);
  // Skip if video element isn't ready yet (prevents 1-frame all-black mask flash)
  const anyFrame = frame as any;
  if (typeof anyFrame.readyState === 'number' && anyFrame.readyState < 2) {
    return state || null;
  }

  const currentVideoTime = typeof anyFrame.currentTime === 'number' ? anyFrame.currentTime : -1;
  // Never re-segment the exact same decoded camera frame when a person is already detected.
  // Never freeze on currentVideoTime === 0 and always keep retrying if no person was detected yet.
  if (
    state &&
    currentVideoTime > 0 &&
    state.lastVideoTime === currentVideoTime &&
    shouldSkipSegmentationFrame(state.lastVideoTime, currentVideoTime, state.personRatio)
  ) {
    return state;
  }

  // Segment at up to ~30fps to keep main thread + GPU responsive
  if (state && now - state.lastSegmentedAt < 32) {
    return state;
  }

  try {
    const segTs = Math.max(lastGlobalSegTimestamp + 1, Math.round(now));
    lastGlobalSegTimestamp = segTs;
    const result = seg.segmentForVideo(frame as TexImageSource, segTs);
    const masks = result?.confidenceMasks;
    if (!masks || masks.length === 0) {
      result?.close?.();
      return state || null;
    }

    // selfie_multiclass_256x256: class 0 = background; classes 1..5 = hair, body-skin, face-skin, clothes, accessories
    const bgMask = masks[0];
    const mw = bgMask.width;
    const mh = bgMask.height;
    const bgData = bgMask.getAsFloat32Array();
    const total = mw * mh;

    let personCount = 0;
    if (!state || state.width !== mw || state.height !== mh) {
      state = {
        width: mw,
        height: mh,
        data: new Uint8Array(total),
        floatBuf: new Float32Array(total),
        lastSegmentedAt: 0,
        lastVideoTime: -1,
        personRatio: 1,
        noPersonFrames: 0,
      };
      // Seed initial frame without lag
      for (let i = 0; i < total; i++) {
        const fg = Math.max(0, Math.min(1, 1.0 - bgData[i]));
        state.floatBuf[i] = fg;
        state.data[i] = Math.round(fg * 255);
        if (fg > 0.35) personCount++;
      }
      TEMPORAL_MASKS.set(sourceId, state);
    } else {
      // Adaptive temporal EMA smoothing: steady on micro-jitter, responsive on real motion
      for (let i = 0; i < total; i++) {
        const fg = Math.max(0, Math.min(1, 1.0 - bgData[i]));
        const prev = state.floatBuf[i];
        const diff = Math.abs(fg - prev);
        const alpha = diff > 0.38 ? 0.52 : 0.28;
        const smoothed = prev * (1.0 - alpha) + fg * alpha;
        state.floatBuf[i] = smoothed;
        state.data[i] = Math.round(smoothed * 255);
        if (smoothed > 0.35) personCount++;
      }
    }

    state.personRatio = total > 0 ? personCount / total : 0;
    state.noPersonFrames = state.personRatio < PERSON_MIN_RATIO ? state.noPersonFrames + 1 : 0;
    state.lastSegmentedAt = now;
    state.lastVideoTime = currentVideoTime;
    result.close();
    return state;
  } catch (err) {
    console.warn('[VBG] Segmentation failed:', err);
    return state || null;
  }
}

// ============================================================================
// WebGL2 Multi-Pass Mask-Weighted Blur Compositor
// ============================================================================

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

// Pass 1: Crop-aligned mask sampling + confidence threshold + 2-4px soft edge feathering
const MASK_REFINE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_rawMask;
uniform vec4 u_cropRect; // (sx/fw, sy/fh, sw/fw, sh/fh)
uniform vec2 u_texelSize;
uniform float u_lowThresh;
uniform float u_highThresh;
uniform float u_featherPx;

float samplePerson(vec2 outUv) {
  vec2 uv = clamp(u_cropRect.xy + outUv * u_cropRect.zw, vec2(0.0), vec2(1.0));
  return texture(u_rawMask, uv).r;
}

void main() {
  // 9-tap Gaussian feather (2-4 px in output space)
  float r = u_featherPx;
  float sum = 0.0;
  float wSum = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      float w = (dx == 0 && dy == 0) ? 4.0 : ((dx == 0 || dy == 0) ? 2.0 : 1.0);
      vec2 off = vec2(float(dx), float(dy)) * u_texelSize * r;
      sum += samplePerson(clamp(v_uv + off, vec2(0.0), vec2(1.0))) * w;
      wSum += w;
    }
  }
  float m = sum / wSum;
  float refined = smoothstep(u_lowThresh, u_highThresh, m);
  outColor = vec4(refined, refined, refined, 1.0);
}`;

// Pass 2 & 3: Separable Mask-Weighted Gaussian Blur (excludes person pixels to prevent halos, clamps borders)
const MASK_WEIGHTED_BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_videoTex;
uniform sampler2D u_maskTex;
uniform vec4 u_cropRect;
uniform vec2 u_dir;      // (1/w, 0) or (0, 1/h)
uniform float u_radius;  // blur radius in pixels
uniform int u_isFirstPass;

void main() {
  if (u_radius <= 0.25) {
    vec2 srcUv = (u_isFirstPass == 1)
      ? clamp(u_cropRect.xy + v_uv * u_cropRect.zw, vec2(0.0), vec2(1.0))
      : v_uv;
    outColor = texture(u_videoTex, srcUv);
    return;
  }

  vec3 colorSum = vec3(0.0);
  float weightSum = 0.0;
  const int SAMPLES = 14; // -14..+14 = 29 taps per pass

  for (int i = -SAMPLES; i <= SAMPLES; i++) {
    float fi = float(i) / float(SAMPLES);
    float gauss = exp(-1.6 * fi * fi);
    vec2 sampleOutUv = clamp(v_uv + u_dir * (fi * u_radius), vec2(0.0), vec2(1.0));

    float personMask = texture(u_maskTex, sampleOutUv).r;
    float bgWeight = max(0.0, 1.0 - personMask);
    float w = gauss * bgWeight;

    vec2 srcUv = (u_isFirstPass == 1)
      ? clamp(u_cropRect.xy + sampleOutUv * u_cropRect.zw, vec2(0.0), vec2(1.0))
      : sampleOutUv;

    colorSum += texture(u_videoTex, srcUv).rgb * w;
    weightSum += w;
  }

  if (weightSum > 0.0005) {
    outColor = vec4(colorSum / weightSum, 1.0);
  } else {
    vec2 fallbackUv = (u_isFirstPass == 1)
      ? clamp(u_cropRect.xy + v_uv * u_cropRect.zw, vec2(0.0), vec2(1.0))
      : v_uv;
    outColor = vec4(texture(u_videoTex, fallbackUv).rgb, 1.0);
  }
}`;

// Pass 4: Composite sharp person over mask-weighted blurred background (or show Debug Mask)
const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_videoTex;
uniform sampler2D u_blurTex;
uniform sampler2D u_maskTex;
uniform vec4 u_cropRect;
uniform int u_debugMask;

void main() {
  // Flip Y only when writing to default framebuffer so WebGL canvas top-left matches 2D canvas
  vec2 outUv = vec2(v_uv.x, 1.0 - v_uv.y);
  float personMask = texture(u_maskTex, outUv).r;
  if (u_debugMask == 1) {
    outColor = vec4(vec3(personMask), 1.0);
    return;
  }
  vec2 srcUv = clamp(u_cropRect.xy + outUv * u_cropRect.zw, vec2(0.0), vec2(1.0));
  vec3 sharp = texture(u_videoTex, srcUv).rgb;
  vec3 blurred = texture(u_blurTex, outUv).rgb;
  outColor = vec4(mix(blurred, sharp, personMask), 1.0);
}`;

class WebGLBlurPipeline {
  public canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private progMask: WebGLProgram;
  private progBlur: WebGLProgram;
  private progComp: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private videoTex: WebGLTexture;
  private rawMaskTex: WebGLTexture;

  private fboW = 0;
  private fboH = 0;
  private maskTex: WebGLTexture | null = null;
  private maskFbo: WebGLFramebuffer | null = null;
  private blurTexA: WebGLTexture | null = null;
  private blurFboA: WebGLFramebuffer | null = null;
  private blurTexB: WebGLTexture | null = null;
  private blurFboB: WebGLFramebuffer | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;

    this.progMask = this.linkProgram(VERT_SRC, MASK_REFINE_FRAG);
    this.progBlur = this.linkProgram(VERT_SRC, MASK_WEIGHTED_BLUR_FRAG);
    this.progComp = this.linkProgram(VERT_SRC, COMPOSITE_FRAG);

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;

    this.videoTex = this.createTex();
    this.rawMaskTex = this.createTex();
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'Shader compile error');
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
      throw new Error(gl.getProgramInfoLog(p) || 'Program link error');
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

    const setupTarget = (
      oldTex: WebGLTexture | null,
      oldFbo: WebGLFramebuffer | null,
      tw: number,
      th: number
    ) => {
      if (oldTex) gl.deleteTexture(oldTex);
      if (oldFbo) gl.deleteFramebuffer(oldFbo);
      const tex = this.createTex();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    };

    const m = setupTarget(this.maskTex, this.maskFbo, w, h);
    this.maskTex = m.tex;
    this.maskFbo = m.fbo;

    const bw = Math.max(64, Math.round(w * 0.5));
    const bh = Math.max(64, Math.round(h * 0.5));
    const a = setupTarget(this.blurTexA, this.blurFboA, bw, bh);
    this.blurTexA = a.tex;
    this.blurFboA = a.fbo;

    const b = setupTarget(this.blurTexB, this.blurFboB, bw, bh);
    this.blurTexB = b.tex;
    this.blurFboB = b.fbo;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public render(params: BlurRenderParams, mask: TemporalMaskState | null): boolean {
    const gl = this.gl;
    const { fw, fh } = getSourceDimensions(params.frame);
    if (fw <= 0 || fh <= 0) return false;

    const renderW = Math.max(64, Math.min(1920, Math.round(params.outW)));
    const renderH = Math.max(64, Math.min(1080, Math.round(params.outH)));
    this.ensureTargets(renderW, renderH);

    // Upload video frame & mask with UNPACK_FLIP_Y_WEBGL = 0 (top-down row 0 -> v=0.0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.frame as TexImageSource);

    // Upload segmentation mask (or all-black fallback while model warms up)
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.rawMaskTex);
    if (mask) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        mask.width,
        mask.height,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        mask.data
      );
    } else {
      const zero = new Uint8Array([0]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, zero);
    }

    // Top-down crop rectangle matching 2D canvas coordinates
    const cropX = params.sx / fw;
    const cropY = params.sy / fh;
    const cropW = params.sw / fw;
    const cropH = params.sh / fh;

    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, renderW, renderH);

    // Pass 1: Refine & 2.5-4px feather mask
    const featherPx = 2.5 + (params.edgeFeather / 100) * 1.5; // 2.5..4.0 px
    const lowThresh = params.edgeRefinement ? 0.28 : 0.38;
    const highThresh = params.edgeRefinement ? 0.72 : 0.62;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskFbo);
    gl.useProgram(this.progMask);
    gl.uniform1i(gl.getUniformLocation(this.progMask, 'u_rawMask'), 1);
    gl.uniform4f(gl.getUniformLocation(this.progMask, 'u_cropRect'), cropX, cropY, cropW, cropH);
    gl.uniform2f(gl.getUniformLocation(this.progMask, 'u_texelSize'), 1 / renderW, 1 / renderH);
    gl.uniform1f(gl.getUniformLocation(this.progMask, 'u_lowThresh'), lowThresh);
    gl.uniform1f(gl.getUniformLocation(this.progMask, 'u_highThresh'), highThresh);
    gl.uniform1f(gl.getUniformLocation(this.progMask, 'u_featherPx'), featherPx);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Resolution-scaled blur radius on half-res FBO (0-100% -> 0..strong creamy bokeh)
    const blurW = Math.max(64, Math.round(renderW * 0.5));
    const blurH = Math.max(64, Math.round(renderH * 0.5));
    const blurRadius = (Math.max(0, Math.min(100, params.blurAmount)) / 100) * (0.065 * Math.max(blurW, blurH));

    // Pass 2: Horizontal mask-weighted blur at half-res (videoTex -> blurFboA)
    gl.viewport(0, 0, blurW, blurH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFboA);
    gl.useProgram(this.progBlur);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.uniform1i(gl.getUniformLocation(this.progBlur, 'u_videoTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progBlur, 'u_maskTex'), 2);
    gl.uniform4f(gl.getUniformLocation(this.progBlur, 'u_cropRect'), cropX, cropY, cropW, cropH);
    gl.uniform2f(gl.getUniformLocation(this.progBlur, 'u_dir'), 1 / blurW, 0);
    gl.uniform1f(gl.getUniformLocation(this.progBlur, 'u_radius'), blurRadius);
    gl.uniform1i(gl.getUniformLocation(this.progBlur, 'u_isFirstPass'), 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 3: Vertical mask-weighted blur at half-res (blurTexA -> blurFboB)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFboB);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTexA);
    gl.uniform2f(gl.getUniformLocation(this.progBlur, 'u_dir'), 0, 1 / blurH);
    gl.uniform1i(gl.getUniformLocation(this.progBlur, 'u_isFirstPass'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 4: Full-res composite to default framebuffer (or debug mask)
    gl.viewport(0, 0, renderW, renderH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.progComp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTexB);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.uniform1i(gl.getUniformLocation(this.progComp, 'u_videoTex'), 0);
    gl.uniform1i(gl.getUniformLocation(this.progComp, 'u_blurTex'), 3);
    gl.uniform1i(gl.getUniformLocation(this.progComp, 'u_maskTex'), 2);
    gl.uniform4f(gl.getUniformLocation(this.progComp, 'u_cropRect'), cropX, cropY, cropW, cropH);
    gl.uniform1i(gl.getUniformLocation(this.progComp, 'u_debugMask'), params.debugMask ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    return true;
  }
}

let webglPipeline: WebGLBlurPipeline | null = null;
let webglFailed = false;
let lastProcessedBlurCanvas: HTMLCanvasElement | null = null;

export function getLastProcessedBlurCanvas(): HTMLCanvasElement | null {
  return lastProcessedBlurCanvas;
}

export function renderSegmentedBackgroundBlur(params: BlurRenderParams): HTMLCanvasElement | null {
  if (webglFailed) return null;
  try {
    if (!webglPipeline) {
      webglPipeline = new WebGLBlurPipeline();
    }
    const mask = updateSegmentationMask(params.sourceId, params.frame, performance.now());
    if (!mask) return null;
    const ok = webglPipeline.render(params, mask);
    if (ok) {
      lastProcessedBlurCanvas = webglPipeline.canvas;
      return webglPipeline.canvas;
    }
    return null;
  } catch (err: any) {
    webglFailed = true;
    setVbgError(err?.message || 'WebGL2 Virtual Background blur failed.');
    return null;
  }
}

let cutoutMaskCanvas: HTMLCanvasElement | null = null;
let cutoutFgCanvas: HTMLCanvasElement | null = null;

/**
 * Returns a transparent foreground cutout canvas of the segmented person
 * aligned to (sx, sy, sw, sh) of `frame`, for Replace mode.
 */
export function renderSegmentedPersonCutout(params: {
  sourceId: string;
  frame: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outW: number;
  outH: number;
  edgeFeather: number;
  edgeRefinement?: boolean;
}): HTMLCanvasElement | null {
  const mask = updateSegmentationMask(params.sourceId, params.frame, performance.now());
  if (!mask) return null;

  const { fw, fh } = getSourceDimensions(params.frame);
  if (fw <= 0 || fh <= 0) return null;

  // Full output resolution (up to 1920x1080) so the person stays razor-sharp
  const cw = Math.max(64, Math.min(1920, Math.round(params.outW)));
  const ch = Math.max(64, Math.min(1080, Math.round(params.outH)));

  if (!cutoutMaskCanvas) cutoutMaskCanvas = document.createElement('canvas');
  if (cutoutMaskCanvas.width !== mask.width) cutoutMaskCanvas.width = mask.width;
  if (cutoutMaskCanvas.height !== mask.height) cutoutMaskCanvas.height = mask.height;
  const mCtx = cutoutMaskCanvas.getContext('2d');
  if (!mCtx) return null;

  // Erode outer 1-texel boundary when Edge Refinement is on to eliminate red/colored wall fringe
  const refine = params.edgeRefinement !== false;
  const lowT = refine ? 0.55 : 0.46;
  const highT = refine ? 0.82 : 0.70;
  const invSpan = 1.0 / (highT - lowT);

  const mw = mask.width;
  const mh = mask.height;
  const imgData = mCtx.createImageData(mw, mh);
  const dst = imgData.data;
  const src = mask.floatBuf;
  for (let y = 0; y < mh; y++) {
    const rowOff = y * mw;
    const upOff = y > 0 ? (y - 1) * mw : rowOff;
    const dnOff = y < mh - 1 ? (y + 1) * mw : rowOff;
    for (let x = 0; x < mw; x++) {
      const idx = rowOff + x;
      let raw = src[idx];
      if (refine) {
        const l = x > 0 ? src[idx - 1] : raw;
        const r = x < mw - 1 ? src[idx + 1] : raw;
        const u = src[upOff + x];
        const d = src[dnOff + x];
        const minNbr = Math.min(raw, l, r, u, d);
        raw = minNbr * 0.65 + raw * 0.35;
      }
      let a = 0;
      if (raw >= highT) {
        a = 255;
      } else if (raw > lowT) {
        const t = (raw - lowT) * invSpan;
        const smooth = t * t * (3.0 - 2.0 * t);
        a = Math.round(smooth * 255);
      }
      const off = idx * 4;
      dst[off] = 255;
      dst[off + 1] = 255;
      dst[off + 2] = 255;
      dst[off + 3] = a;
    }
  }
  mCtx.putImageData(imgData, 0, 0);

  if (!cutoutFgCanvas) cutoutFgCanvas = document.createElement('canvas');
  if (cutoutFgCanvas.width !== cw) cutoutFgCanvas.width = cw;
  if (cutoutFgCanvas.height !== ch) cutoutFgCanvas.height = ch;
  const fCtx = cutoutFgCanvas.getContext('2d');
  if (!fCtx) return null;

  fCtx.clearRect(0, 0, cw, ch);
  fCtx.globalCompositeOperation = 'source-over';
  fCtx.drawImage(params.frame, params.sx, params.sy, params.sw, params.sh, 0, 0, cw, ch);

  const msx = (params.sx / fw) * mask.width;
  const msy = (params.sy / fh) * mask.height;
  const msw = (params.sw / fw) * mask.width;
  const msh = (params.sh / fh) * mask.height;

  fCtx.save();
  fCtx.globalCompositeOperation = 'destination-in';
  const featherPx = 0.4 + (params.edgeFeather / 100) * 1.2;
  if ('filter' in fCtx) {
    fCtx.filter = `blur(${featherPx.toFixed(1)}px)`;
  }
  fCtx.drawImage(cutoutMaskCanvas, msx, msy, msw, msh, 0, 0, cw, ch);
  fCtx.restore();
  fCtx.globalCompositeOperation = 'source-over';

  return cutoutFgCanvas;
}
