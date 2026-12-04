'use client';

import { useEffect, useRef } from 'react';
import { mountSurfaceWave, surfaceHeight } from '@/lib/chat/surface-wave';

function section(fixed: number, across: boolean) {
  return Array.from({ length: 49 }, (_, i) => {
    const t = i / 24 - 1;
    const x = across ? t : fixed;
    const y = across ? fixed : t;
    const screenX = 160 + x * 80 - y * 65;
    const screenY = 109 + x * 30 + y * 30 - surfaceHeight(x, y);
    return (i === 0 ? 'M' : 'L') + screenX.toFixed(2) + ',' + screenY.toFixed(2);
  }).join(' ');
}

const mesh = Array.from({ length: 21 }, (_, i) => {
  const t = i / 10 - 1;
  return section(t, true) + ' ' + section(t, false);
}).join(' ');
const ridge = section(-0.2, true);

export default function AnalysisGraphic({ animated = false }: { animated?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (animated && canvas.current) return mountSurfaceWave(canvas.current)?.dispose;
  }, [animated]);

  if (animated) {
    return <canvas ref={canvas} className="analysis-graphic mesh-wave" width={320} height={190} aria-hidden="true" />;
  }
  return (
    <svg viewBox="0 0 320 190" className="analysis-graphic" fill="none" aria-hidden="true" focusable="false">
      <path d="M15 109 160 169 305 109 160 49Z" fill="currentColor" opacity=".04" />
      <path d="m15 119 145 60 145-60 M15 114l145 60 145-60" stroke="currentColor" opacity=".22" />
      <path d={mesh} stroke="currentColor" strokeWidth=".85" strokeLinejoin="round" />
      <path d={ridge} stroke="var(--nx-text)" strokeWidth="1.5" />
    </svg>
  );
}
