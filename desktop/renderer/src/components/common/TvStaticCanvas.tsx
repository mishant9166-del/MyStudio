import { useEffect, useRef } from 'react';

interface TvStaticCanvasProps {
  width?: number;
  height?: number;
  className?: string;
  'data-testid'?: string;
}

/**
 * Silent, on-screen-only ~15 fps old-TV "no signal" static (fine grey dots on dark background).
 * Unmounts completely when a visible layer is added. Never rendered on #main-preview-canvas,
 * so recordings, streams, and snapshots never contain it.
 */
export const TvStaticCanvas = ({
  width = 320,
  height = 180,
  className = 'absolute inset-0 w-full h-full pointer-events-none',
  'data-testid': dataTestId,
}: TvStaticCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    const buf32 = new Uint32Array(imgData.data.buffer);
    let seed = (Math.random() * 0xffffffff) >>> 0;

    const drawNoise = () => {
      for (let i = 0; i < buf32.length; i++) {
        // Fast xorshift32 PRNG for fine grey static dots on dark #0E1117 background
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const r = seed & 0xff;
        // Dark base (~14..24) with occasional fine grey/light-grey static specks
        const v = r > 228 ? 85 + ((r - 228) * 3) : 14 + (r & 15);
        buf32[i] = (0xff << 24) | (v << 16) | (v << 8) | v;
      }
      ctx.putImageData(imgData, 0, 0);
    };

    drawNoise();
    const timer = window.setInterval(drawNoise, 67); // ~15 fps
    return () => window.clearInterval(timer);
  }, [width, height]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      data-testid={dataTestId}
      className={className}
    />
  );
};
