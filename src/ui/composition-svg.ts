export function renderCompositionSvg(key: string): string {
  const s = 'stroke="currentColor" stroke-width="1.4" fill="none"';
  const dim = 'stroke="currentColor" stroke-opacity="0.32" stroke-width="1" stroke-dasharray="3 2" fill="none"';
  const dot = 'fill="var(--ef-signal)" stroke="var(--ef-ink)" stroke-width="1.3"';
  const blk = 'fill="currentColor" fill-opacity="0.16"';
  const map: Record<string, string> = {
    thirds: `<line x1="53" y1="6" x2="53" y2="94" ${dim}/><line x1="107" y1="6" x2="107" y2="94" ${dim}/><line x1="6" y1="35" x2="154" y2="35" ${dim}/><line x1="6" y1="65" x2="154" y2="65" ${dim}/><line x1="107" y1="35" x2="36" y2="50" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.2"/><circle cx="107" cy="35" r="6" ${dot}/>`,
    spiral: `<rect x="6" y="6" width="148" height="88" ${dim}/><line x1="98" y1="6" x2="98" y2="94" ${dim}/><line x1="98" y1="60" x2="154" y2="60" ${dim}/><path d="M6,94 A88,88 0 0,1 98,6 A54,54 0 0,1 154,60 A34,34 0 0,1 120,94 A22,22 0 0,1 98,72" ${s}/><circle cx="108" cy="64" r="5" ${dot}/>`,
    symmetry: `<line x1="80" y1="6" x2="80" y2="94" ${dim}/><rect x="20" y="14" width="24" height="72" ${blk}/><rect x="116" y="14" width="24" height="72" ${blk}/><line x1="44" y1="14" x2="80" y2="48" ${dim}/><line x1="116" y1="14" x2="80" y2="48" ${dim}/><circle cx="80" cy="48" r="6" ${dot}/>`,
    negspace: `<rect x="10" y="10" width="140" height="80" fill="none" stroke="currentColor" stroke-opacity="0.18" stroke-width="1"/><rect x="112" y="42" width="16" height="40" ${blk}/><circle cx="120" cy="35" r="5.5" ${dot}/>`,
    diagonal: `<line x1="10" y1="90" x2="150" y2="10" ${s}/><line x1="10" y1="60" x2="112" y2="10" ${dim}/><circle cx="58" cy="63" r="4.5" fill="currentColor" fill-opacity="0.5"/><circle cx="110" cy="33" r="6" ${dot}/>`,
    triangle: `<polygon points="80,14 30,86 130,86" ${blk}/><polygon points="80,14 30,86 130,86" ${s}/><circle cx="80" cy="18" r="5.5" ${dot}/>`,
    scurve: `<path d="M22,90 C28,50 132,58 128,12" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="102" cy="42" r="5.5" ${dot}/>`,
    leading: `<line x1="6" y1="94" x2="80" y2="42" ${s}/><line x1="154" y1="94" x2="80" y2="42" ${s}/><line x1="6" y1="6" x2="80" y2="42" ${dim}/><line x1="154" y1="6" x2="80" y2="42" ${dim}/><circle cx="80" cy="42" r="6" ${dot}/>`,
    frame: `<rect x="6" y="6" width="148" height="88" ${blk}/><rect x="34" y="18" width="92" height="64" fill="var(--ef-panel)" stroke="currentColor" stroke-width="1.5"/><circle cx="80" cy="50" r="6" ${dot}/>`,
    layers: `<polygon points="6,6 48,6 32,94 6,94" fill="currentColor" fill-opacity="0.28"/><line x1="90" y1="88" x2="154" y2="62" ${dim}/><rect x="74" y="34" width="18" height="52" ${blk}/><circle cx="83" cy="28" r="5.5" ${dot}/>`,
    ots: `<ellipse cx="26" cy="78" rx="34" ry="42" fill="currentColor" fill-opacity="0.3"/><circle cx="106" cy="36" r="6.5" ${dot}/><line x1="106" y1="42" x2="106" y2="88" ${dim}/>`,
    fill: `<circle cx="80" cy="46" r="46" ${blk}/><circle cx="63" cy="40" r="4.5" ${dot}/><circle cx="97" cy="40" r="4.5" ${dot}/><line x1="20" y1="40" x2="140" y2="40" ${dim}/>`,
    cover: `<text x="80" y="29" text-anchor="middle" font-size="22" font-weight="800" letter-spacing="4" fill="currentColor" fill-opacity="0.82">MAG</text><rect x="66" y="22" width="28" height="68" ${blk}/><circle cx="80" cy="28" r="5.5" ${dot}/>`,
    mondrian: `<rect x="6" y="6" width="60" height="88" ${blk}/><rect x="66" y="6" width="88" height="44" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="66" y="50" width="44" height="44" fill="var(--ef-signal)" fill-opacity="0.65" stroke="currentColor" stroke-width="1.4"/><line x1="66" y1="6" x2="66" y2="94" ${s}/><circle cx="66" cy="40" r="5" ${dot}/>`,
    corner: `<polygon points="6,94 6,42 58,94" ${blk}/><circle cx="32" cy="72" r="5" ${dot}/><circle cx="126" cy="24" r="6" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>`,
    void: `<rect x="6" y="6" width="148" height="88" fill="none" stroke="currentColor" stroke-opacity="0.16"/><circle cx="78" cy="46" r="18" fill="var(--ef-signal)" fill-opacity="0.28"/><circle cx="78" cy="46" r="5" ${dot}/><path d="M18,84 Q78,60 138,88" ${dim}/>`,
  };
  return `<svg viewBox="0 0 160 100" aria-hidden="true">${map[key] || map.thirds}</svg>`;
}
