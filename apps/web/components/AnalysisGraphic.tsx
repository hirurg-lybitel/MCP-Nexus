'use client';

import { useEffect, useRef } from 'react';
import { mountSurfaceWave } from '@/lib/chat/surface-wave';

export default function AnalysisGraphic({ repeatDelayMs }: { repeatDelayMs?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvas.current) return mountSurfaceWave(canvas.current, repeatDelayMs);
  }, [repeatDelayMs]);

  return <canvas ref={canvas} className="analysis-graphic" width={320} height={190} aria-hidden="true" />;
}
