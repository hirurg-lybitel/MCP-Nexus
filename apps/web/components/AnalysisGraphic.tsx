// A projected wire surface used as the workspace illustration, independent of report data.
function project(x: number, y: number) {
  const peak = Math.exp(-3.4 * ((x - 0.1) ** 2 + (y + 0.22) ** 2));
  const shoulder = Math.exp(-5 * ((x + 0.65) ** 2 + (y - 0.3) ** 2));
  return [(160 + x * 80 - y * 65).toFixed(2), (109 + x * 30 + y * 30 - peak * 74 - shoulder * 21).toFixed(2)].join(',');
}

function section(fixed: number, across: boolean) {
  return Array.from({ length: 49 }, (_, i) => {
    const t = i / 24 - 1;
    return (i === 0 ? 'M' : 'L') + (across ? project(t, fixed) : project(fixed, t));
  }).join(' ');
}

const mesh = Array.from({ length: 21 }, (_, i) => {
  const t = i / 10 - 1;
  return section(t, true) + ' ' + section(t, false);
}).join(' ');

export default function AnalysisGraphic() {
  return (
    <svg viewBox="0 0 320 190" className="analysis-graphic" fill="none" aria-hidden="true" focusable="false">
      <path d="M15 109 160 169 305 109 160 49Z" fill="currentColor" opacity=".04" />
      <path d="m15 119 145 60 145-60 M15 114l145 60 145-60" stroke="currentColor" opacity=".22" />
      <path d={mesh} stroke="currentColor" strokeWidth=".85" strokeLinejoin="round" />
      <path d={section(-0.2, true)} stroke="var(--nx-text)" strokeWidth="1.5" />
    </svg>
  );
}
