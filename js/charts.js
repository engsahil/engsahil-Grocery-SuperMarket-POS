/* ============================================================
   charts.js — Tiny dependency-free SVG charts
   ============================================================ */
(function (global) {
  "use strict";

  // data: [{label, value}]  opts: {height, color, type}
  function barChart(data, opts) {
    opts = opts || {};
    const h = opts.height || 180;
    const w = 100; // viewBox units; scales to container
    const max = Math.max(1, ...data.map((d) => d.value));
    const n = data.length || 1;
    const gap = n > 1 ? 1.5 : 0;
    const bw = (w - gap * (n - 1)) / n;
    const colors = opts.colors || ["#2563eb"];
    let bars = "";
    data.forEach((d, i) => {
      const bh = (d.value / max) * (h - 24);
      const x = i * (bw + gap);
      const y = h - bh - 18;
      const c = colors[i % colors.length];
      bars += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="1.5" fill="${c}"/>`;
      bars += `<text x="${x + bw / 2}" y="${h - 6}" font-size="3.4" text-anchor="middle" fill="#64748b">${esc(d.label)}</text>`;
    });
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
  }

  // data: [{label, value}] line chart over time
  function lineChart(data, opts) {
    opts = opts || {};
    const h = opts.height || 180;
    const w = 100;
    const pad = 6;
    const max = Math.max(1, ...data.map((d) => d.value));
    const min = Math.min(0, ...data.map((d) => d.value));
    const n = data.length || 1;
    const step = n > 1 ? (w - pad * 2) / (n - 1) : 0;
    const pts = data.map((d, i) => {
      const x = pad + i * step;
      const y = h - pad - ((d.value - min) / (max - min || 1)) * (h - pad * 2);
      return [x, y];
    });
    const line = pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" ");
    const area = line + ` L${pts[pts.length - 1][0].toFixed(2)} ${h - pad} L${pts[0][0].toFixed(2)} ${h - pad} Z`;
    const dots = pts.map((p) => `<circle cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="1.4" fill="#2563eb"/>`).join("");
    const labels = data.map((d, i) => `<text x="${pts[i][0].toFixed(2)}" y="${h - 1}" font-size="3.2" text-anchor="middle" fill="#64748b">${esc(d.label)}</text>`).join("");
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2563eb" stop-opacity="0.18"/><stop offset="100%" stop-color="#2563eb" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#lg)"/>
      <path d="${line}" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-linejoin="round"/>
      ${dots}${labels}
    </svg>`;
  }

  function donut(data, opts) {
    opts = opts || {};
    const size = opts.size || 160;
    const r = size / 2 - 14;
    const cx = size / 2, cy = size / 2;
    const total = data.reduce((s, d) => s + d.value, 0) || 1;
    const colors = opts.colors || ["#2563eb", "#16a34a", "#d97706", "#dc2626", "#0891b2", "#475569"];
    let angle = -90;
    const segs = data.map((d, i) => {
      const frac = d.value / total;
      const a2 = angle + frac * 360;
      const large = a2 - angle > 180 ? 1 : 0;
      const x1 = cx + r * Math.cos((angle * Math.PI) / 180);
      const y1 = cy + r * Math.sin((angle * Math.PI) / 180);
      const x2 = cx + r * Math.cos((a2 * Math.PI) / 180);
      const y2 = cy + r * Math.sin((a2 * Math.PI) / 180);
      const path = `M${cx} ${cy} L${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
      angle = a2;
      return `<path d="${path}" fill="${colors[i % colors.length]}"/>`;
    }).join("");
    const center = opts.center || "";
    return `<svg viewBox="0 0 ${size} ${size}" style="width:${size}px;height:${size}px" xmlns="http://www.w3.org/2000/svg">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#f1f5f9"/>${segs}
      <circle cx="${cx}" cy="${cy}" r="${r - 22}" fill="#fff"/>
      <text x="${cx}" y="${cy - 2}" font-size="13" text-anchor="middle" fill="#0f172a" font-weight="700">${center}</text>
      <text x="${cx}" y="${cy + 14}" font-size="8" text-anchor="middle" fill="#64748b">${opts.sub || ""}</text>
    </svg>`;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  }

  global.Charts = { barChart, lineChart, donut };
})(window);
