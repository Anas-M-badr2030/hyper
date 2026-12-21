/* ==========================================================================
   رسوم بيانية SVG خفيفة (بدون أي مكتبات خارجية)
   ========================================================================== */
(function () {
  const A = App;
  // ألوان الرسم بتتبع الثيم: نفس الدرجات الغامقة على الخلفية الفاتحة، ودرجات فاتحة على الغامق
  const PAL_LIGHT = ['#0d3b2e', '#1f7fb8', '#c98a12', '#7a3fa8', '#2f8f4e', '#b23a3a', '#3f6fb8', '#a9731a'];
  const PAL_DARK = ['#7ee2b8', '#8ec6f0', '#f0c674', '#d9a8f0', '#8fdcaa', '#f4aca4', '#9ec7f0', '#e6c07a'];
  function isDark() {
    const t = document.documentElement.getAttribute('data-theme');
    return t === 'dark';
  }
  function palette() { return isDark() ? PAL_DARK : PAL_LIGHT; }
  function tone() {
    return isDark()
      ? { line: '#7ee2b8', fill: '#7ee2b8', label: '#a3b6ab', grid: '#273a31', value: '#eef4f0' }
      : { line: '#0d3b2e', fill: '#0d3b2e', label: '#5f6f67', grid: '#e3e9e5', value: '#10201a' };
  }
  const PALETTE = PAL_LIGHT;

  function fmt(v) {
    const n = Number(v || 0);
    if (Math.abs(n) >= 1000000) { return (n / 1000000).toFixed(1) + 'م'; }
    if (Math.abs(n) >= 1000) { return (n / 1000).toFixed(1) + 'ك'; }
    return n.toFixed(0);
  }

  function line(series, opts) {
    opts = opts || {};
    const vw = Math.min(720, Math.max(300, (window.innerWidth || 900) - (window.innerWidth < 600 ? 74 : 96)));
    const small = vw < 430;
    const w = vw, h = opts.height || (small ? 168 : 200), pad = small ? 30 : 36;
    const t = tone();
    if (!series.length) { return '<div class="empty">مفيش بيانات في الفترة دي</div>'; }
    const max = Math.max.apply(null, series.map(s => s.value).concat([1]));
    const step = series.length > 1 ? (w - pad * 2) / (series.length - 1) : 0;
    const pts = series.map((s, i) => {
      const x = pad + i * step;
      const y = h - pad - (s.value / max) * (h - pad * 2);
      return [x, y];
    });
    const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const area = path + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (h - pad) + ' L' + pts[0][0].toFixed(1) + ' ' + (h - pad) + ' Z';
    const dots = pts.map((p, i) => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (small ? 2.4 : 3) + '" fill="' + t.line + '"/>' +
      '<title>' + A.esc(series[i].label) + ': ' + A.money(series[i].value) + '</title>').join('');
    // عدد التسميات على المحور بيتقلّل مع ضيق الشاشة عشان متتراكبش
    const maxTicks = small ? 4 : 8;
    const every = Math.max(1, Math.ceil(series.length / maxTicks));
    const labels = series.map((s, i) => {
      if (series.length > maxTicks && i % every !== 0) { return ''; }
      return '<text x="' + pts[i][0].toFixed(1) + '" y="' + (h - 8) + '" font-size="' + (small ? 11 : 12) + '" fill="' + t.label + '" text-anchor="middle">' +
        A.esc(String(s.label).slice(5)) + '</text>';
    }).join('');
    const gridLine = '<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="' + t.grid + '" stroke-width="1"/>';
    const gid = 'gline-' + Math.random().toString(36).slice(2, 7);
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;display:block">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + t.fill + '" stop-opacity=".26"/><stop offset="100%" stop-color="' + t.fill + '" stop-opacity="0"/></linearGradient></defs>' +
      gridLine +
      '<path d="' + area + '" fill="url(#' + gid + ')"/>' +
      '<path d="' + path + '" fill="none" stroke="' + t.line + '" stroke-width="2.4" stroke-linejoin="round"/>' +
      dots + labels +
      '</svg>';
  }

  function bars(series, opts) {
    opts = opts || {};
    if (!series.length) { return '<div class="empty">مفيش بيانات</div>'; }
    const f = typeof opts.fmt === 'function' ? opts.fmt : A.money;
    const max = Math.max.apply(null, series.map(s => s.value).concat([1]));
    const pal = palette();
    return '<div class="cbars">' + series.map((s, i) =>
      '<div class="cbar"><span class="cl">' + A.esc(s.label) + '</span>' +
      '<span class="ct"><i style="width:' + Math.max(2, (s.value / max) * 100) + '%;background:' + (pal[i % pal.length]) + '"></i></span>' +
      '<b class="cv">' + f(s.value) + '</b></div>').join('') + '</div>';
  }

  function donut(series, opts) {
    const pal = palette();
    const t = tone();
    const total = series.reduce((s, x) => s + x.value, 0);
    if (!total) { return '<div class="empty">مفيش بيانات</div>'; }
    const r = 54, c = 2 * Math.PI * r;
    let off = 0;
    const arcs = series.map((s, i) => {
      const frac = s.value / total;
      const seg = '<circle cx="70" cy="70" r="' + r + '" fill="none" stroke="' + pal[i % pal.length] + '" stroke-width="20"' +
        ' stroke-dasharray="' + (frac * c).toFixed(2) + ' ' + (c - frac * c).toFixed(2) + '"' +
        ' stroke-dashoffset="' + (-off * c).toFixed(2) + '" transform="rotate(-90 70 70)">' +
        '<title>' + A.esc(s.label) + ': ' + A.money(s.value) + '</title></circle>';
      off += frac;
      return seg;
    }).join('');
    return '<div class="cdonut"><svg viewBox="0 0 140 140" style="width:150px;height:150px;flex:0 0 auto">' + arcs +
      '<text x="70" y="64" text-anchor="middle" font-size="12" fill="' + t.label + '">الإجمالي</text>' +
      '<text x="70" y="84" text-anchor="middle" font-size="16" font-weight="700" fill="' + t.value + '">' + fmt(total) + '</text></svg>' +
      '<div class="clegend">' + series.map((s, i) =>
        '<div class="clrow"><i style="background:' + pal[i % pal.length] + '"></i><span>' + A.esc(s.label) + '</span>' +
        '<b>' + A.money(s.value) + '</b><em>' + Math.round(s.value / total * 100) + '٪</em></div>').join('') + '</div></div>';
  }

  A.charts = { line, bars, donut, fmt, PALETTE };
})();
