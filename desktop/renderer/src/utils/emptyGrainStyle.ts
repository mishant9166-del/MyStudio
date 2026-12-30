import type { CSSProperties } from 'react';

// Subtle, still charcoal grain texture using a static inline SVG fractalNoise data URI.
// Rendered only on-screen (never on the recording/streaming/snapshot canvas).
const GRAIN_SVG_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.06'/%3E%3C/svg%3E\")";

export const EMPTY_CHARCOAL_GRAIN_STYLE: CSSProperties = {
  backgroundColor: '#12141A',
  backgroundImage: `${GRAIN_SVG_DATA_URI}, radial-gradient(circle at 50% 42%, rgba(255,255,255,0.03), rgba(0,0,0,0.22))`,
  backgroundRepeat: 'repeat, no-repeat',
};
