// Calm, muted Figma-style vector schematic thumbnail renderer for CogBoard scenes.
// Imported dynamically by home-ui.js (never statically by main.js).

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Parse a hex color into luminance so we NEVER render dark/saturated colors as solid fills.
function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// Blend any color gently toward white so even bright accents become soft studio pastels.
function softTint(hex, whiteRatio = 0.88) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const mix = c => Math.round(c * (1 - whiteRatio) + 255 * whiteRatio);
  return `rgb(${mix(rgb[0])},${mix(rgb[1])},${mix(rgb[2])})`;
}

const SOFT_STICKY = {
  yellow: ['#fef9c3', '#e5d48a'],
  amber: ['#fef3c7', '#e5cfa0'],
  green: ['#ecfdf5', '#b7e4cc'],
  emerald: ['#ecfdf5', '#b7e4cc'],
  blue: ['#eff6ff', '#bfdbfe'],
  sky: ['#f0f9ff', '#bae6fd'],
  purple: ['#f5f3ff', '#ddd6fe'],
  pink: ['#fdf2f8', '#fbcfe8'],
  rose: ['#fff1f2', '#fecdd3'],
  gray: ['#f8fafc', '#cbd5e1']
};

function cardStyle(n) {
  const raw = String(n.color || n.bg || '').toLowerCase();
  if (n.type === 'frame') {
    const tint = raw.startsWith('#') ? softTint(raw, 0.92) : '#f8fafc';
    return { fill: tint || '#f8fafc', stroke: '#cbd5e1', bar: '#cbd5e1', accent: raw.startsWith('#') ? softTint(raw, 0.45) : '#94a3b8' };
  }
  if (n.type === 'sticky') {
    if (SOFT_STICKY[raw]) return { fill: SOFT_STICKY[raw][0], stroke: SOFT_STICKY[raw][1], bar: '#cbd5e1' };
    if (raw.startsWith('#')) {
      const rgb = hexToRgb(raw);
      const isAlreadyPastel = rgb && (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) > 215;
      return { fill: isAlreadyPastel ? raw : (softTint(raw, 0.86) || '#fef9c3'), stroke: '#e2e8f0', bar: '#cbd5e1' };
    }
    return { fill: '#fef9c3', stroke: '#e5d48a', bar: '#d6c57a' };
  }
  if (n.type === 'callout') {
    return { fill: '#94a3b8', stroke: '#64748b' };
  }
  if (n.type === 'link') {
    const accent = raw.startsWith('#') ? raw : '#315cec';
    return { fill: '#ffffff', stroke: '#cbd5e1', bar: '#cbd5e1', accent };
  }
  if (n.type === 'code') {
    const accent = raw.startsWith('#') ? raw : '#315cec';
    return { fill: '#fafbfd', stroke: '#cbd5e1', bar: '#cbd5e1', accent };
  }
  if (['circuitBench', 'externalPlot', 'waveform', 'rc', 'circuit3d', 'nnDataset', 'nnNetwork', 'nnTrainer', 'nnGraph', 'nnProbe'].includes(n.type)) {
    return { fill: '#ffffff', stroke: '#cbd5e1', bar: '#cbd5e1', accent: '#64748b', wave: '#0d9488' };
  }
  if (['formula', 'matrix', 'plot', 'atg'].includes(n.type)) {
    return { fill: '#ffffff', stroke: '#cbd5e1', bar: '#d8dee9', accent: '#6366f1' };
  }
  if (n.type === 'image') {
    return { fill: '#f8fafc', stroke: '#cbd5e1', bar: '#cbd5e1', accent: '#94a3b8' };
  }
  // Ordinary note / text / rect / ellipse / diamond: always clean white or whisper-soft tint
  const tint = raw.startsWith('#') ? softTint(raw, 0.91) : '#ffffff';
  const accent = raw.startsWith('#') ? softTint(raw, 0.48) : '#cbd5e1';
  return { fill: tint || '#ffffff', stroke: '#d1d5db', bar: '#cbd5e1', accent };
}

export function renderBoardThumb(scene) {
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const edges = Array.isArray(scene?.edges) ? scene.edges : [];
  const strokes = Array.isArray(scene?.ink?.strokes) ? scene.ink.strokes : [];
  if (!nodes.length && !strokes.length) return '';

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const n of nodes) {
    if (n.hidden) continue;
    const w = Number(n.w) || 180, h = Number(n.h) || 90;
    expand(n.x, n.y);
    expand(n.x + w, n.y + h);
  }
  for (const st of strokes.slice(0, 80)) {
    for (const pt of (st.points || [])) {
      expand(pt[0] ?? pt.x, pt[1] ?? pt.y);
    }
  }
  if (!Number.isFinite(minX)) return '';

  const bw = Math.max(120, maxX - minX);
  const bh = Math.max(80, maxY - minY);
  const padX = Math.max(40, bw * 0.08);
  const padY = Math.max(30, bh * 0.10);
  const vx = minX - padX, vy = minY - padY, vw = bw + padX * 2, vh = bh + padY * 2;
  const sw = Math.max(1.2, Math.min(vw, vh) * 0.005);
  const parts = [];

  const visibleNodes = nodes.filter(n => !n.hidden);
  const byId = new Map(visibleNodes.map(n => [n.id, n]));

  // 1. Frames (whisper-soft background zones)
  for (const n of visibleNodes) {
    if (n.type !== 'frame') continue;
    const st = cardStyle(n);
    const r = Math.min(18, Math.min(n.w, n.h) * 0.06);
    parts.push(`<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${r}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}" stroke-dasharray="${sw * 3} ${sw * 2}"/>`);
    parts.push(`<rect x="${n.x + sw * 3.5}" y="${n.y + sw * 3}" width="${Math.min(n.w * 0.36, sw * 28)}" height="${sw * 2.8}" rx="${sw * 1.4}" fill="${st.accent}" opacity="0.55"/>`);
  }

  // 2. Edges (subtle connectors)
  for (const e of edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const x1 = a.x + (a.w || 160) / 2, y1 = a.y + (a.h || 80) / 2;
    const x2 = b.x + (b.w || 160) / 2, y2 = b.y + (b.h || 80) / 2;
    const col = e.kind === 'data' ? '#0d9488' : '#94a3b8';
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${sw * 1.15}" opacity="0.45"/>`);
  }

  // 3. Regular cards & elements
  for (const n of visibleNodes) {
    if (n.type === 'frame') continue;
    const w = Number(n.w) || 160, h = Number(n.h) || 80;
    const st = cardStyle(n);

    if (n.type === 'callout') {
      const r = Math.max(sw * 3.8, Math.min(w, h) * 0.34);
      parts.push(`<circle cx="${n.x + w / 2}" cy="${n.y + h / 2}" r="${r}" fill="#64748b" opacity="0.55"/>`);
      continue;
    }
    if (n.type === 'divider') {
      parts.push(`<line x1="${n.x}" y1="${n.y + h / 2}" x2="${n.x + w}" y2="${n.y + h / 2}" stroke="#cbd5e1" stroke-width="${sw * 1.2}"/>`);
      continue;
    }
    if (n.type === 'ellipse') {
      parts.push(`<ellipse cx="${n.x + w / 2}" cy="${n.y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`);
      continue;
    }
    if (n.type === 'diamond') {
      const cx = n.x + w / 2, cy = n.y + h / 2;
      parts.push(`<polygon points="${cx},${n.y} ${n.x + w},${cy} ${cx},${n.y + h} ${n.x},${cy}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`);
      continue;
    }

    const r = Math.min(12, Math.min(w, h) * 0.12);
    parts.push(`<rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="${r}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${sw}"/>`);

    if (n.type === 'link') {
      parts.push(`<rect x="${n.x}" y="${n.y}" width="${Math.max(4, sw * 2.5)}" height="${h}" rx="${sw}" fill="${st.accent || '#315cec'}" opacity="0.82"/>`);
      const pad = Math.min(18, w * 0.08);
      const barH = Math.max(sw * 2.2, Math.min(9, h * 0.12));
      parts.push(`<rect x="${n.x + pad + sw * 2}" y="${n.y + h * 0.28}" width="${Math.max(12, w * 0.56)}" height="${barH}" rx="${barH / 2}" fill="#334155" opacity="0.58"/>`);
      parts.push(`<rect x="${n.x + pad + sw * 2}" y="${n.y + h * 0.56}" width="${Math.max(12, w * 0.40)}" height="${barH * 0.72}" rx="${barH / 2}" fill="#2563eb" opacity="0.45"/>`);
    } else if (n.type === 'code') {
      parts.push(`<rect x="${n.x}" y="${n.y}" width="${w}" height="${Math.max(4, sw * 2.5)}" rx="${sw}" fill="${st.accent || '#315cec'}" opacity="0.82"/>`);
      const pad = Math.min(20, w * 0.06);
      const barH = Math.max(sw * 1.9, Math.min(8, h * 0.08));
      const y0 = n.y + h * 0.30;
      parts.push(`<rect x="${n.x + pad}" y="${y0}" width="${Math.max(18, w * 0.52)}" height="${barH}" rx="${barH / 2}" fill="#7c3aed" opacity="0.45"/>`);
      parts.push(`<rect x="${n.x + pad + w * 0.04}" y="${y0 + h * 0.22}" width="${Math.max(18, w * 0.68)}" height="${barH}" rx="${barH / 2}" fill="#d97706" opacity="0.42"/>`);
      parts.push(`<rect x="${n.x + pad}" y="${y0 + h * 0.44}" width="${Math.max(18, w * 0.44)}" height="${barH}" rx="${barH / 2}" fill="#2563eb" opacity="0.40"/>`);
    } else if (['circuitBench', 'externalPlot', 'waveform', 'rc', 'circuit3d'].includes(n.type)) {
      const pad = Math.min(14, w * 0.08);
      const topH = Math.max(sw * 2.4, Math.min(12, h * 0.11));
      parts.push(`<rect x="${n.x + pad}" y="${n.y + pad}" width="${w * 0.38}" height="${topH}" rx="${topH / 2}" fill="#cbd5e1"/>`);
      const yMid = n.y + h * 0.60, amp = h * 0.20;
      const x0 = n.x + w * 0.10, dx = (w * 0.80) / 4;
      parts.push(`<path d="M${x0},${yMid} Q${x0 + dx * 0.5},${yMid - amp} ${x0 + dx},${yMid} T${x0 + dx * 2},${yMid} T${x0 + dx * 3},${yMid} T${x0 + dx * 4},${yMid}" fill="none" stroke="${st.wave}" stroke-width="${sw * 1.45}" stroke-linecap="round" opacity="0.62"/>`);
    } else if (n.type === 'image') {
      // Subtle schematic grid + wire trace glyph for embedded schematic image cards
      const pad = Math.min(20, w * 0.08);
      const ix = n.x + pad, iy = n.y + pad, iw = w - pad * 2, ih = h - pad * 2;
      parts.push(`<rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${r * 0.5}" fill="#ffffff" stroke="#e2e8f0" stroke-width="${sw * 0.9}"/>`);
      parts.push(`<path d="M${ix + iw * 0.12},${iy + ih * 0.32} H${ix + iw * 0.45} V${iy + ih * 0.68} H${ix + iw * 0.86} M${ix + iw * 0.28},${iy + ih * 0.68} H${ix + iw * 0.64} V${iy + ih * 0.28}" fill="none" stroke="#94a3b8" stroke-width="${sw * 1.15}" opacity="0.55"/>`);
      parts.push(`<rect x="${ix + iw * 0.40}" y="${iy + ih * 0.40}" width="${iw * 0.18}" height="${ih * 0.20}" rx="${sw * 1.5}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="${sw}"/>`);
    } else if (w > 40 && h > 24) {
      const lh = Math.max(sw * 2.1, Math.min(9, h * 0.10));
      const pad = Math.min(16, w * 0.09);
      parts.push(`<rect x="${n.x + pad}" y="${n.y + pad}" width="${Math.max(12, w * 0.48)}" height="${lh}" rx="${lh / 2}" fill="${st.accent || '#cbd5e1'}" opacity="0.62"/>`);
      if (h > 48) {
        parts.push(`<rect x="${n.x + pad}" y="${n.y + pad + lh * 2.1}" width="${Math.max(12, w * 0.72)}" height="${lh * 0.72}" rx="${lh / 2}" fill="#cbd5e1" opacity="0.72"/>`);
      }
      if (h > 92) {
        parts.push(`<rect x="${n.x + pad}" y="${n.y + pad + lh * 3.7}" width="${Math.max(12, w * 0.58)}" height="${lh * 0.72}" rx="${lh / 2}" fill="#e2e8f0" opacity="0.85"/>`);
      }
    }
  }

  // 4. Ink strokes (downsampled)
  for (const st of strokes.slice(0, 80)) {
    const pts = st.points || [];
    if (pts.length < 2) continue;
    const step = Math.max(1, Math.floor(pts.length / 22));
    const d = [];
    for (let i = 0; i < pts.length; i += step) {
      const x = pts[i][0] ?? pts[i].x, y = pts[i][1] ?? pts[i].y;
      d.push(`${d.length ? 'L' : 'M'}${Math.round(x)},${Math.round(y)}`);
    }
    parts.push(`<path d="${d.join(' ')}" fill="none" stroke="${esc(st.color || '#475569')}" stroke-width="${Math.max(sw * 1.1, st.width || 2)}" stroke-linecap="round" stroke-linejoin="round" opacity="${st.tool === 'highlight' ? 0.28 : 0.72}"/>`);
  }

  return `<svg viewBox="${Math.round(vx)} ${Math.round(vy)} ${Math.round(vw)} ${Math.round(vh)}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}
