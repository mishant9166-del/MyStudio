import React, { useEffect, useRef, useState } from 'react';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;
uniform float uTime, uDim, uOnAir;
uniform vec2 uRes, uLight, uVel;
uniform vec3 uRipple[4];          // x, y, start time
out vec4 outColor;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
             mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float height(vec2 p){
  float w = noise(p*1.4 + vec2(uTime*0.05, 0.0));
  float h = 0.060*sin(p.x*9.0 + w*3.0 + p.y*1.2)
          + 0.025*sin(p.x*19.0 - w*4.0 + uTime*0.25)
          + 0.035*noise(p*3.0 - uTime*0.04);
  vec2 d = p - uLight;
  h -= min(length(uVel), 1.0) * 0.05 * exp(-dot(d,d)*30.0);
  for(int i=0;i<4;i++){
    float age = uTime - uRipple[i].z;
    if(age > 0.0 && age < 2.5){
      float r = length(p - uRipple[i].xy) - age*0.55;
      h += 0.018*sin(r*55.0)*exp(-r*r*90.0)*(1.0 - age/2.5);
    }
  }
  return h;
}
void main(){
  vec2 p = (gl_FragCoord.xy - 0.5*uRes) / uRes.y;
  float e = 1.5/uRes.y, h = height(p);
  vec3 n = normalize(vec3(h - height(p+vec2(e,0)),
                          h - height(p+vec2(0,e)), e));
  vec3 L = normalize(vec3(uLight - p, 0.45));
  vec3 V = vec3(0,0,1);
  float diff = max(dot(n,L), 0.0);
  float spec = pow(max(dot(n, normalize(L+V)), 0.0), 28.0);
  float sheen = pow(1.0 - n.z, 2.0);
  float spot = exp(-dot(p-uLight, p-uLight)*2.2);
  vec3 col = vec3(0.89,0.91,0.945) + (diff - L.z)*0.35
           + spot*0.07 + spec*spot*0.08;
  col = mix(col, col*vec3(1.0,0.86,0.84), uOnAir);
  col *= 1.0 - 0.12*uDim;
  col += (hash(gl_FragCoord.xy) - 0.5)/255.0;
  outColor = vec4(col, 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('WebGL2 shader compile error:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function clientToShaderCoord(clientX, clientY) {
  const h = Math.max(1, window.innerHeight);
  const w = window.innerWidth;
  return {
    x: (clientX - w * 0.5) / h,
    y: -(clientY - h * 0.5) / h,
  };
}

export default function LoginBackground({ isPasswordFocused = false, isOnAir = false }) {
  const canvasRef = useRef(null);
  const [useFallback, setUseFallback] = useState(false);

  const targetsRef = useRef({
    dim: isPasswordFocused ? 1 : 0,
    onAir: isOnAir ? 1 : 0,
  });

  useEffect(() => {
    targetsRef.current.dim = isPasswordFocused ? 1 : 0;
  }, [isPasswordFocused]);

  useEffect(() => {
    targetsRef.current.onAir = isOnAir ? 1 : 0;
  }, [isOnAir]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });

    if (!gl) {
      setUseFallback(true);
      return undefined;
    }

    let program = null;
    let vertShader = null;
    let fragShader = null;
    let vao = null;

    let uTimeLoc = null;
    let uDimLoc = null;
    let uOnAirLoc = null;
    let uResLoc = null;
    let uLightLoc = null;
    let uVelLoc = null;
    let uRippleLoc = null;

    let rafId = 0;
    let disposed = false;
    let contextLost = false;
    let elapsedTime = 0;
    let lastTimestamp = 0;
    let lastTypingRippleAt = -1000;

    let currentDim = targetsRef.current.dim;
    let currentOnAir = targetsRef.current.onAir;

    const targetLight = { x: -0.18, y: 0.12 };
    const light = { x: -0.18, y: 0.12 };
    const vel = { x: 0, y: 0 };

    const rippleData = new Float32Array([
      0, 0, -100,
      0, 0, -100,
      0, 0, -100,
      0, 0, -100,
    ]);
    let rippleSlot = 0;

    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let isTouchDevice = coarseQuery.matches;
    let prefersReducedMotion = reducedMotionQuery.matches;

    const pushRipple = (x, y) => {
      if (prefersReducedMotion) return;
      const offset = rippleSlot * 3;
      rippleData[offset] = x;
      rippleData[offset + 1] = y;
      rippleData[offset + 2] = elapsedTime;
      rippleSlot = (rippleSlot + 1) % 4;
    };

    const destroyGL = () => {
      if (vao) {
        gl.deleteVertexArray(vao);
        vao = null;
      }
      if (program) {
        gl.deleteProgram(program);
        program = null;
      }
      if (vertShader) {
        gl.deleteShader(vertShader);
        vertShader = null;
      }
      if (fragShader) {
        gl.deleteShader(fragShader);
        fragShader = null;
      }
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const displayW = rect.width || window.innerWidth;
      const displayH = rect.height || window.innerHeight;
      const width = Math.max(1, Math.floor(displayW * dpr));
      const height = Math.max(1, Math.floor(displayH * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const initGL = () => {
      destroyGL();
      vertShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      fragShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (!vertShader || !fragShader) {
        destroyGL();
        setUseFallback(true);
        return false;
      }

      program = gl.createProgram();
      if (!program) {
        destroyGL();
        setUseFallback(true);
        return false;
      }

      gl.attachShader(program, vertShader);
      gl.attachShader(program, fragShader);
      gl.linkProgram(program);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.error('WebGL2 program link error:', gl.getProgramInfoLog(program));
        destroyGL();
        setUseFallback(true);
        return false;
      }

      vao = gl.createVertexArray();
      uTimeLoc = gl.getUniformLocation(program, 'uTime');
      uDimLoc = gl.getUniformLocation(program, 'uDim');
      uOnAirLoc = gl.getUniformLocation(program, 'uOnAir');
      uResLoc = gl.getUniformLocation(program, 'uRes');
      uLightLoc = gl.getUniformLocation(program, 'uLight');
      uVelLoc = gl.getUniformLocation(program, 'uVel');
      uRippleLoc = gl.getUniformLocation(program, 'uRipple[0]');

      resize();
      setUseFallback(false);
      return true;
    };

    const drawFrame = () => {
      if (disposed || contextLost || !program) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform1f(uTimeLoc, elapsedTime);
      gl.uniform1f(uDimLoc, currentDim);
      gl.uniform1f(uOnAirLoc, currentOnAir);
      gl.uniform2f(uResLoc, canvas.width, canvas.height);
      gl.uniform2f(uLightLoc, light.x, light.y);
      gl.uniform2f(uVelLoc, vel.x, vel.y);
      gl.uniform3fv(uRippleLoc, rippleData);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    const loop = (now) => {
      if (disposed || contextLost || document.visibilityState === 'hidden' || prefersReducedMotion) {
        rafId = 0;
        return;
      }

      if (lastTimestamp === 0) {
        lastTimestamp = now;
      }
      const deltaSec = Math.min((now - lastTimestamp) / 1000, 0.05);
      lastTimestamp = now;

      if (deltaSec >= 0.015 || elapsedTime === 0) {
        elapsedTime += deltaSec;

        if (isTouchDevice) {
          targetLight.x = 0.28 * Math.sin(elapsedTime * 0.28);
          targetLight.y = 0.16 * Math.cos(elapsedTime * 0.21);
        }

        // Spring light toward target; vel fades out when target stops
        const stiffness = 26.0;
        const damping = Math.exp(-7.5 * deltaSec);
        const ax = (targetLight.x - light.x) * stiffness;
        const ay = (targetLight.y - light.y) * stiffness;
        vel.x = (vel.x + ax * deltaSec) * damping;
        vel.y = (vel.y + ay * deltaSec) * damping;
        light.x += vel.x * deltaSec;
        light.y += vel.y * deltaSec;

        // Ease uDim and uOnAir smoothly
        const ease = 1 - Math.exp(-6.0 * deltaSec);
        currentDim += (targetsRef.current.dim - currentDim) * ease;
        currentOnAir += (targetsRef.current.onAir - currentOnAir) * ease;

        drawFrame();
      }

      rafId = requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (rafId || disposed || contextLost) return;
      lastTimestamp = 0;
      if (prefersReducedMotion) {
        vel.x = 0;
        vel.y = 0;
        drawFrame();
        return;
      }
      if (document.visibilityState !== 'hidden') {
        rafId = requestAnimationFrame(loop);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleMouseMove = (e) => {
      if (isTouchDevice || prefersReducedMotion) return;
      const pt = clientToShaderCoord(e.clientX, e.clientY);
      targetLight.x = pt.x;
      targetLight.y = pt.y;
    };

    const handlePointerDown = (e) => {
      if (prefersReducedMotion) return;
      const pt = clientToShaderCoord(e.clientX, e.clientY);
      pushRipple(pt.x, pt.y);
    };

    const handleKeyDown = () => {
      if (prefersReducedMotion) return;
      const now = performance.now();
      if (now - lastTypingRippleAt < 150) return;
      lastTypingRippleAt = now;

      const active = document.activeElement;
      if (active && typeof active.getBoundingClientRect === 'function') {
        const rect = active.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const pt = clientToShaderCoord(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
          pushRipple(pt.x, pt.y);
          return;
        }
      }
      pushRipple(0.2, 0.0);
    };

    const handleResize = () => {
      resize();
      if (prefersReducedMotion) {
        drawFrame();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleCoarseChange = (e) => {
      isTouchDevice = e.matches;
    };

    const handleReducedMotionChange = (e) => {
      prefersReducedMotion = e.matches;
      stopLoop();
      if (prefersReducedMotion) {
        for (let i = 0; i < 4; i += 1) {
          rippleData[i * 3 + 2] = -100;
        }
        vel.x = 0;
        vel.y = 0;
      }
      startLoop();
    };

    const handleContextLost = (e) => {
      e.preventDefault();
      contextLost = true;
      stopLoop();
      setUseFallback(true);
    };

    const handleContextRestored = () => {
      contextLost = false;
      if (initGL()) {
        startLoop();
      }
    };

    if (initGL()) {
      startLoop();
    }

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    coarseQuery.addEventListener('change', handleCoarseChange);
    reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    return () => {
      disposed = true;
      stopLoop();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      coarseQuery.removeEventListener('change', handleCoarseChange);
      reducedMotionQuery.removeEventListener('change', handleReducedMotionChange);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      destroyGL();
    };
  }, []);

  if (useFallback) {
    return <div className="login-bg-fallback" aria-hidden="true" />;
  }

  return (
    <canvas
      ref={canvasRef}
      className="login-bg-canvas"
      aria-hidden="true"
    />
  );
}
