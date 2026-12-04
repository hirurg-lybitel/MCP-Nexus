const divisions = 26;
// Sample an additional point halfway along each visible wire segment.
const stride = 2 * divisions + 1;
const duration = 4600;

function surfaceHeight(x: number, y: number) {
  const peak = Math.exp(-3.4 * ((x - 0.1) ** 2 + (y + 0.22) ** 2));
  const shoulder = Math.exp(-5 * ((x + 0.65) ** 2 + (y - 0.3) ** 2));
  return peak * 74 + shoulder * 21;
}

function smoothstep(t: number) {
  const a = Math.max(0, Math.min(1, t));
  return a * a * (3 - 2 * a);
}

// Project a fixed x/y lattice. Only the elevation of its vertices changes.
const grid = Array.from({ length: stride * stride }, (_, index) => {
  const x = (index % stride) / divisions - 1;
  const y = Math.floor(index / stride) / divisions - 1;
  return {
    screenX: 160 + x * 80 - y * 65,
    groundY: 109 + x * 30 + y * 30,
    rest: surfaceHeight(x, y),
    radius: Math.hypot((x + 0.83) * 0.94, y + 0.77),
    edge: smoothstep((1 - Math.abs(x)) / 0.36) * smoothstep((1 - Math.abs(y)) / 0.36),
  };
});

export function mountSurfaceWave(canvas: HTMLCanvasElement, repeatDelayMs?: number) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const ctx: CanvasRenderingContext2D = context;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const heights = new Float64Array(grid.length);
  const screenY = new Float64Array(grid.length);
  let elapsed = 0;
  let previousTime: number | undefined;
  let request = 0;
  let repeatTimer = 0;
  let visible = false;

  function edgeTo(from: number, to: number) {
    const mid = (from + to) / 2;
    const controlY = 2 * screenY[mid] - (screenY[from] + screenY[to]) / 2;
    ctx.quadraticCurveTo(grid[mid].screenX, controlY, grid[to].screenX, screenY[to]);
  }

  function draw() {
    if (!canvas.width || !canvas.height) return;
    const t = elapsed / duration;
    const radius = -0.22 + 3.12 * t;
    const strength = 40 * smoothstep(t / 0.12) * smoothstep((1 - t) / 0.16);
    for (let i = 0; i < grid.length; i++) {
      const p = grid[i];
      const d = p.radius - radius;
      // A curved crest and a smaller trailing crest travel away from the back corner.
      const packet = Math.exp(-2.8 * d * d) * Math.cos(8.8 * d);
      const displacement = strength * p.edge * (1 - 0.48 * p.rest / 80) * packet;
      // In shallow areas the trough compresses gently against the base.
      const depth = 2 + p.rest * 0.74;
      heights[i] = p.rest + (displacement < 0 ? depth * Math.tanh(displacement / depth) : displacement);
      screenY[i] = p.groundY - heights[i];
    }

    ctx.setTransform(canvas.width / 320, 0, 0, canvas.height / 190, 0, 0);
    ctx.clearRect(0, 0, 320, 190);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = '#42605a';
    ctx.beginPath();
    for (const y of [114, 119]) {
      ctx.moveTo(15, y); ctx.lineTo(160, y + 60); ctx.lineTo(305, y);
    }
    ctx.stroke();

    // Paint opaque facets from back to front so a crest hides the mesh behind it.
    for (let row = 0; row < divisions; row++) {
      for (let col = 0; col < divisions; col++) {
        const back = 2 * (row * stride + col);
        const right = back + 2;
        const left = back + 2 * stride;
        const front = left + 2;
        const dx = (heights[right] - heights[back]) / (160 / divisions);
        const dy = (heights[left] - heights[back]) / (160 / divisions);
        const light = Math.max(0, (0.72 - 0.32 * dx + 0.58 * dy) / Math.hypot(1, dx, dy));
        const elevation = Math.min(1, heights[back] / 85);
        const tone = Math.round(13 * light + 8 * elevation);
        ctx.fillStyle = `rgb(${18 + tone}, ${32 + tone}, ${32 + tone})`;
        ctx.beginPath();
        ctx.moveTo(grid[back].screenX, screenY[back]);
        edgeTo(back, right);
        edgeTo(right, front);
        edgeTo(front, left);
        edgeTo(left, back);
        ctx.closePath();
        ctx.fill();

        const ink = Math.round(43 * light + 36 * elevation);
        ctx.strokeStyle = `rgb(${94 + ink}, ${152 + ink}, ${136 + ink})`;
        ctx.lineWidth = 0.72;
        ctx.beginPath();
        ctx.moveTo(grid[right].screenX, screenY[right]);
        edgeTo(right, back);
        edgeTo(back, left);
        ctx.stroke();
        if (row === divisions - 1 || col === divisions - 1) {
          ctx.beginPath();
          ctx.moveTo(grid[front].screenX, screenY[front]);
          if (row === divisions - 1) edgeTo(front, left);
          ctx.moveTo(grid[front].screenX, screenY[front]);
          if (col === divisions - 1) edgeTo(front, right);
          ctx.stroke();
        }
      }
    }
  }

  function tick(now: number) {
    if (previousTime !== undefined) elapsed = Math.min(duration, elapsed + now - previousTime);
    previousTime = now;
    draw();
    if (elapsed < duration) {
      request = requestAnimationFrame(tick);
    } else {
      sync();
    }
  }
  function sync() {
    cancelAnimationFrame(request);
    window.clearTimeout(repeatTimer);
    previousTime = undefined;
    request = 0;
    if (reduced.matches) {
      elapsed = duration;
      draw();
    } else if (visible && !document.hidden) {
      if (elapsed < duration) {
        request = requestAnimationFrame(tick);
      } else if (repeatDelayMs !== undefined) {
        repeatTimer = window.setTimeout(replay, repeatDelayMs);
      }
    }
  }
  function replay() {
    elapsed = 0;
    sync();
  }
  function onHover(event: PointerEvent) {
    if (event.pointerType !== 'touch' && elapsed >= duration) replay();
  }
  function resize() {
    const width = canvas.getBoundingClientRect().width;
    const pixels = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixels);
    canvas.height = Math.round(width * pixels * 190 / 320);
    draw();
  }
  const size = new ResizeObserver(resize);
  const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
  resize();
  size.observe(canvas);
  visibility.observe(canvas);
  if (repeatDelayMs === undefined) canvas.addEventListener('pointerenter', onHover);
  reduced.addEventListener('change', replay);
  document.addEventListener('visibilitychange', sync);
  return () => {
    cancelAnimationFrame(request);
    window.clearTimeout(repeatTimer);
    size.disconnect();
    visibility.disconnect();
    canvas.removeEventListener('pointerenter', onHover);
    reduced.removeEventListener('change', replay);
    document.removeEventListener('visibilitychange', sync);
  };
}
