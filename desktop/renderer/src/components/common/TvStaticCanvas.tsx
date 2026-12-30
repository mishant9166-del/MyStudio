import { useEffect, useRef } from 'react';

interface TvStaticCanvasProps {
  className?: string;
  'data-testid'?: string;
}

/**
 * Silent, on-screen-only, still 1px soft grain on a #181818 base.
 * Draws once per resize (no flicker, no bright dots).
 * Never rendered on #main-preview-canvas, so recordings, streams, and snapshots never contain it.
 */
export const TvStaticCanvas = ({
  className = 'absolute inset-0 w-full h-full pointer-events-none',
  'data-testid': dataTestId,
}: TvStaticCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderGrain = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width === w && canvas.height === h) return;

      canvas.width = w;
      canvas.height = h;

      const imgData = ctx.createImageData(w, h);
      const buf32 = new Uint32Array(imgData.data.buffer);
      let seed = 0x9e3779b9;

      for (let i = 0; i < buf32.length; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        // Base #181818 (24) with small soft +/- 5 brightness variation, 1px dots, no bright dots
        const delta = (seed % 11) - 5;
        const v = 24 + delta;
        buf32[i] = (0xff << 24) | (v << 16) | (v << 8) | v;
      }
      ctx.putImageData(imgData, 0, 0);
    };

    renderGrain();
    const ro = new ResizeObserver(renderGrain);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid={dataTestId}
      className={className}
    />
  );
};
