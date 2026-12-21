/* ==========================================================================
   الجرد: جلسات جرد بالباركود — مقارنة بالرصيد الدفتري، طباعة الفروق، ترحيل التسويات
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let curId = 0;
  let ses = null, lines = [];

  function render(el) {
    if (curId) return paintSession(el);
    el.innerHTML =
      '<div class="page-head"><h2>الجرد</h2><span class="sub">جلسات جرد بالباركود — بنقارن بالرصيد الدفتري وبنرحّل الفروق</span>' +
      '<div class="spacer"></div><button class="btn pri" id="st-new">+ جلسة جرد جديدة</button></div>' +
      '<div class="card"><div class="card-h"><h3>جلسات الجرد</h3><div class="spacer"></div><span class="sub" id="st-count"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>رقم</th><th>المخزن</th><th>الحالة</th>' +
      '<th class="n">أصناف</th><th class="n">فيها فرق</th><th class="n">قيمة الفرق</th><th>بدأت</th><th>اعتُمدت</th><th></th></tr></thead>' +
      '<tbody id="st-body"></tbody></table></div></div>';
    el.querySelector('#st-new').onclick = newSession;
    loadList();
    S.onCatalog = () => { if (S.view === 'stocktake' && !curId) loadList(); };
  }

  async function loadList() {
    const body = document.getElementById('st-body');
    if (!body) return;
    try {
      const r = await A.api('stocktake_list', {});
      const list = r.sessions || [];
      const cnt = document.getElementById('st-count');
      if (cnt) cnt.textContent = list.length + ' جلسة';
      if (!list.length) {
        body.innerHTML = '<tr><td colspan="9"><div class="empty">مفيش جلسات جرد لسه — ابدأ جلسة جديدة</div></td></tr>';
        return;
      }
      body.innerHTML = list.map(s => {
        const open = s.status === 'open';
        const dv = Number(s.diff_value || 0);
        return '<tr><td class="num">' + A.esc(String(s.no)) + '</td>' +
          '<td>' + A.esc(s.warehouse || '—') + '</td>' +
          '<td>' + (open ? '<span class="badge warn">جاري</span>' : '<span class="badge ok">معتمد</span>') + '</td>' +
          '<td class="n num">' + (s.lines_count || 0) + '</td>' +
          '<td class="n num">' + (s.diff_count || 0) + '</td>' +
          '<td class="n num" style="color:' + (dv < 0 ? 'var(--red)' : (dv > 0 ? 'var(--g2)' : 'var(--ink3)')) + '">' + A.money(dv) + '</td>' +
          '<td style="font-size:12px">' + A.esc((s.created_at || '').slice(0, 16)) + (s.user_name ? '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(s.user_name) + '</div>' : '') + '</td>' +
          '<td style="font-size:12px">' + (s.closed_at ? A.esc((s.closed_at || '').slice(0, 16)) : '—') + '</td>' +
          '<td style="white-space:nowrap"><button class="btn ghost" data-open="' + s.id + '" style="font-size:11.5px;padding:3px 8px">' + (open ? 'متابعة' : 'عرض') + '</button>' +
          '<button class="btn ghost" data-print="' + s.id + '" style="font-size:11.5px;padding:3px 8px">طباعة</button>' +
          (open ? '<button class="btn ghost" data-del="' + s.id + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">حذف</button>' : '') +
          '</td></tr>';
      }).join('');
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { curId = Number(b.dataset.open); A.go('stocktake'); });
      body.querySelectorAll('[data-print]').forEach(b => b.onclick = () => printSheet(Number(b.dataset.print)));
      body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => delSession(Number(b.dataset.del)));
    } catch (e) {
      body.innerHTML = '<tr><td colspan="9"><div class="empty">' + A.esc(e.message) + '</div></td></tr>';
    }
  }

  function whSelect(id, val) {
    return '<select id="' + id + '">' + A.warehouses().map(w =>
      '<option value="' + w.id + '"' + (Number(val) === Number(w.id) ? ' selected' : '') + '>' + A.esc(w.name) + '</option>').join('') + '</select>';
  }

  function newSession() {
    A.modal({
      title: 'جلسة جرد جديدة', size: 'narrow',
      body: '<div class="fld"><label>المخزن اللي بنجرده</label>' + whSelect('n-wh', A.cashierWh()) + '</div>' +
        '<div class="fld" style="margin-top:10px"><label>ملاحظة (اختياري)</label><input type="text" id="n-note" placeholder="جرد آخر الشهر / جرد مفاجئ"></div>' +
        '<div class="hint">هتبدأ تمسح الباركود بالأصناف اللي بتعدّها، والنظام هيقارن بالرصيد الدفتري. الفروق مش بتترحّل للمخزون غير لما تعتمد الجلسة.</div>',
      footer: '<button class="btn pri" data-ok>ابدأ الجرد</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            const r = await A.api('stocktake_new', {
              warehouse_id: Number(el.querySelector('#n-wh').value),
              note: el.querySelector('#n-note').value.trim()
            });
            close();
            curId = r.id;
            A.toast('بدأت جلسة جرد رقم ' + r.no, 'ok');
            A.go('stocktake');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function delSession(id) {
    A.confirmBox('حذف جلسة جرد', 'الجلسة هتتحذف بكل الأصناف اللي فيها، ومفيش حاجة هتتغير في المخزون. تأكد؟', 'احذف', async () => {
      try {
        await A.api('stocktake_delete', { id: id });
        A.toast('اتحذفت', 'ok');
        loadList();
      } catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  /* ------------------------------------------------------------ شاشة الجلسة */
  /* ------------------------------------------------- استيراد جرد من Excel */
  function importSheet(file) {
    const reader = new FileReader();
    A.toast('بنقرأ الملف…');
    reader.onload = async () => {
      try {
        const res = await fetch('stocktake-import.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: A.S.token, session_id: curId, file_name: file.name, file_b64: reader.result })
        });
        let d;
        try { d = await res.json(); } catch (e) { throw new Error('رد السيرفر مش مفهوم — جرّب تاني'); }
        if (!d || !d.ok) throw new Error((d && d.error) || 'فشل الاستيراد');
        showImportReport(d, file.name);
        const host = document.getElementById('view');
        if (host && curId) await paintSession(host);
      } catch (e) {
        A.toast(e.message, 'bad');
      }
    };
    reader.onerror = () => A.toast('تعذّر قراءة الملف', 'bad');
    reader.readAsDataURL(file);
  }

  function showImportReport(d, fname) {
    const s = d.stats || {};
    const row = (k, v) => '<tr><td>' + k + '</td><td><b>' + v + '</b></td></tr>';
    let body = '<div class="hint" style="margin-bottom:8px">الملف: ' + A.esc(fname) + '</div>' +
      '<table class="tbl"><tbody>' +
      row('سطور فيها بيانات', (s.read || 0)) +
      row('أصناف اتسجلت في الجلسة', (s.counted || 0)) +
      row('أصناف كانت متسجلة واتحدّث عددها', (s.updated || 0)) +
      row('سطور من غير عدد — اتجاهلت', (s.empty || 0)) +
      row('أعداد مطابقة للي متسجل', (s.unchanged || 0)) +
      row('أصناف في الجلسة بعد الاستيراد', (d.lines_in_session || 0) + ' من ' + (d.items_total || 0)) +
      '</tbody></table>';

    const tbl = (title, arr, cols) => {
      if (!arr || !arr.length) return '';
      return '<h4 style="margin:14px 0 6px">' + title + ' (' + arr.length + ')</h4>' +
        '<div class="tw" style="max-height:240px;overflow:auto"><table class="tbl"><thead><tr>' +
        cols.map(c => '<th>' + c[0] + '</th>').join('') + '</tr></thead><tbody>' +
        arr.map(it => '<tr>' + cols.map(c => '<td>' + A.esc(String(it[c[1]] == null ? '' : it[c[1]])) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>';
    };

    body += tbl('أصناف مش موجودة في النظام', d.unmatched, [['سطر', 'row'], ['الاسم', 'name'], ['الكود', 'code'], ['الباركود', 'barcode']]);
    body += tbl('أعداد مرفوضة', d.invalid, [['سطر', 'row'], ['الاسم', 'name'], ['القيمة', 'value'], ['السبب', 'why']]);
    body += tbl('أصناف في سطور معتمدة — مش بتتعدل', d.applied_skipped, [['سطر', 'row'], ['الاسم', 'name']]);

    if (!(d.unmatched || []).length && !(d.invalid || []).length) {
      body += '<div class="hint" style="margin-top:10px;color:var(--ok)">كل السطور اللي فيها أعداد اتسجلت من غير مشاكل.</div>';
    }
    body += '<div class="hint" style="margin-top:10px">الأصناف اللي خانة العدد بتاعتها فاضية ما اتلمستش خالص. الاعتماد لسه بإيدك.</div>';

    A.modal({ title: 'نتيجة استيراد الجرد', body: body, footer: '<button class="btn pri" data-ok>تمام</button>' });
    const ok = document.querySelector('#modal-host [data-ok]');
    if (ok) ok.onclick = () => { const m = ok.closest('.mask'); if (m) m.remove(); };
  }

  async function paintSession(el) {
    try {
      const r = await A.api('stocktake_get', { id: curId });
      ses = r.session; lines = r.lines || [];
    } catch (e) {
      curId = 0;
      el.innerHTML = '<div class="empty">' + A.esc(e.message) + '</div>';
      return;
    }
    const open = ses.status === 'open';
    el.innerHTML =
      '<div class="page-head"><h2>جرد رقم ' + A.esc(String(ses.no)) + '</h2>' +
      '<span class="sub">' + A.esc(ses.warehouse || '') + ' · ' + (open ? 'جاري' : 'معتمد') +
      ' · بدأ ' + A.esc((ses.created_at || '').slice(0, 16)) + (ses.note ? ' · ' + A.esc(ses.note) : '') + '</span>' +
      '<div class="spacer"></div>' +
      (open ? '<button class="btn" id="st-import">استيراد جرد من Excel</button>' : '') +
      (open ? '<button class="btn pri" id="st-apply">اعتماد الجرد وترحيل الفروق</button>' : '') +
      (open ? '<input type="file" id="st-file" accept=".xlsx,.csv" style="display:none">' : '') +
      '<button class="btn" id="st-print">طباعة فروق الجرد</button>' +
      '<button class="btn ghost" id="st-back">رجوع للقائمة</button></div>' +
      (open ?
        '<div class="card" style="margin-bottom:12px"><div class="card-b">' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
        '<div class="fld" style="flex:1;min-width:260px"><label>باركود الصنف</label>' +
        '<input type="text" id="st-scan" placeholder="امسح الباركود وبعدها Enter" autocomplete="off" style="font-size:17px"></div>' +
        '<div class="fld" style="flex:1;min-width:240px"><label>أو ابحث باسم الصنف</label>' +
        '<input type="text" id="st-find" placeholder="اسم الصنف…" autocomplete="off"></div>' +
        '</div><div id="st-sug" style="margin-top:10px"></div></div></div>' : '') +
      '<div class="kpis" id="st-kpis" style="grid-template-columns:repeat(4,1fr)"></div>' +
      '<div class="card"><div class="card-h"><h3>أصناف الجرد</h3><div class="spacer"></div><span class="sub" id="st-lcount"></span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>الصنف</th><th>الباركود</th><th class="n">رصيد النظام</th>' +
      '<th class="n" style="width:120px">المجرود</th><th class="n">الفرق</th><th class="n">قيمة الفرق</th><th></th></tr></thead>' +
      '<tbody id="st-lines"></tbody></table></div></div>';

    el.querySelector('#st-back').onclick = () => { curId = 0; A.go('stocktake'); };
    el.querySelector('#st-print').onclick = () => printSheet(curId);
    const impBtn = el.querySelector('#st-import');
    const impFile = el.querySelector('#st-file');
    if (impBtn && impFile) {
      impBtn.onclick = () => impFile.click();
      impFile.onchange = () => { if (impFile.files && impFile.files[0]) importSheet(impFile.files[0]); };
    }
    const ap = el.querySelector('#st-apply');
    if (ap) ap.onclick = applySession;
    paintKpis();
    paintLines();
    const scan = el.querySelector('#st-scan');
    const find = el.querySelector('#st-find');
    if (scan) {
      scan.focus();
      scan.onkeydown = e => {
        if (e.key !== 'Enter') return;
        const v = scan.value.trim();
        if (!v) return;
        scan.value = '';
        addByBarcode(v);
      };
    }
    if (find) {
      find.oninput = () => suggest(find.value.trim());
      find.onkeydown = e => {
        if (e.key !== 'Enter') return;
        const first = document.querySelector('#st-sug [data-add]');
        if (first) first.click();
      };
    }
  }

  function suggest(q) {
    const host = document.getElementById('st-sug');
    if (!host) return;
    if (!q) { host.innerHTML = ''; return; }
    const ql = q.toLowerCase();
    const hits = S.items.filter(i => i.kind !== 'service' &&
      ((i.name || '').toLowerCase().includes(ql) || String(i.barcode || '').includes(q)))
      .slice(0, 8);
    if (!hits.length) { host.innerHTML = '<div class="hint">مفيش صنف بالاسم ده</div>'; return; }
    host.innerHTML = hits.map(i => {
      const counted = (lines.find(l => Number(l.item_id) === Number(i.id)) || {}).counted_qty;
      return '<button class="btn ghost" data-add="' + i.id + '" style="margin:0 6px 6px 0;font-size:12px">' +
        A.esc(i.name) + (counted != null ? ' <b style="color:var(--g2)">(' + A.qtyText(i, counted) + ')</b>' : '') + '</button>';
    }).join('');
    host.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addById(Number(b.dataset.add)));
  }

  async function addByBarcode(code) {
    try {
      const r = await A.api('stocktake_count', { session_id: curId, barcode: code });
      A.toast('اتسجل: ' + r.item.name, 'ok');
      await reloadLines();
      const f = document.getElementById('st-find');
      if (f && f.value) suggest(f.value.trim());
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function addById(itemId) {
    try {
      const r = await A.api('stocktake_count', { session_id: curId, item_id: itemId, qty: 1, add: 1 });
      A.toast('اتسجل: ' + r.item.name, 'ok');
      await reloadLines();
      const f = document.getElementById('st-find');
      if (f && f.value) suggest(f.value.trim());
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  async function reloadLines() {
    try {
      const r = await A.api('stocktake_get', { id: curId });
      ses = r.session; lines = r.lines || [];
      paintKpis(); paintLines();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function paintKpis() {
    const host = document.getElementById('st-kpis');
    if (!host) return;
    const diffs = lines.filter(l => Math.abs(Number(l.counted_qty) - Number(l.system_qty)) > 0.0005);
    const short = diffs.reduce((s, l) => s + Math.min(0, Number(l.counted_qty) - Number(l.system_qty)), 0);
    const over = diffs.reduce((s, l) => s + Math.max(0, Number(l.counted_qty) - Number(l.system_qty)), 0);
    const val = lines.reduce((s, l) => s + (Number(l.counted_qty) - Number(l.system_qty)) * Number(l.cost || 0), 0);
    host.innerHTML =
      kpi('أصناف اتجرت', String(lines.length), 'من إجمالي ' + S.items.filter(i => i.kind !== 'service').length + ' صنف') +
      kpi('فيها فرق', String(diffs.length), diffs.length ? 'محتاجة مراجعة' : 'كل حاجة مطابقة') +
      kpi('عجز / زيادة (كمية)', Math.round(short * 100) / 100 + ' / ' + Math.round(over * 100) / 100, 'ناقص / زايد') +
      kpi('قيمة الفرق', A.money(val) + ' <small>ج.م</small>', val < 0 ? 'عجز في قيمة المخزون' : 'زيادة في قيمة المخزون');
  }

  function kpi(lbl, val, foot) {
    return '<div class="kpi"><div class="lbl">' + lbl + '</div><div class="v">' + val + '</div><div class="foot">' + foot + '</div></div>';
  }

  function paintLines() {
    const body = document.getElementById('st-lines');
    if (!body) return;
    const open = ses && ses.status === 'open';
    const cnt = document.getElementById('st-lcount');
    if (cnt) cnt.textContent = lines.length + ' صنف';
    if (!lines.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty">امسح باركود أول صنف عشان يبدأ العد</div></td></tr>';
      return;
    }
    body.innerHTML = lines.map(l => {
      const sys = Number(l.system_qty), c = Number(l.counted_qty);
      const d = c - sys;
      const v = d * Number(l.cost || 0);
      const col = Math.abs(d) < 0.0005 ? 'var(--ink3)' : (d < 0 ? 'var(--red)' : 'var(--g2)');
      return '<tr><td style="font-weight:500">' + A.esc(l.name || '—') + '</td>' +
        '<td class="num" style="color:var(--ink3);font-size:12px">' + A.esc(l.barcode || '—') + '</td>' +
        '<td class="n num">' + A.qtyText(l, sys) + '</td>' +
        '<td class="n">' + (open
          ? '<input type="text" inputmode="decimal" data-l="' + l.id + '" value="' + c + '" style="width:86px;text-align:center;padding:5px">'
          : '<b>' + A.qtyText(l, c) + '</b>') + '</td>' +
        '<td class="n num" style="color:' + col + ';font-weight:600">' + (d > 0 ? '+' : '') + (Math.round(d * 1000) / 1000) + '</td>' +
        '<td class="n num" style="color:' + col + '">' + A.money(v) + '</td>' +
        '<td>' + (open ? '<button class="btn ghost" data-rm="' + l.id + '" style="font-size:11.5px;padding:3px 8px;color:var(--red)">حذف</button>' : '') + '</td></tr>';
    }).join('');
    body.querySelectorAll('[data-l]').forEach(inp => {
      inp.onchange = async () => {
        const q = A.parseNum(inp.value);
        try {
          await A.api('stocktake_set', { line_id: Number(inp.dataset.l), qty: q });
          const l = lines.find(x => Number(x.id) === Number(inp.dataset.l));
          if (l) l.counted_qty = q;
          paintKpis(); paintLines();
        } catch (e) { A.toast(e.message, 'bad'); reloadLines(); }
      };
      inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
    });
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
      try {
        await A.api('stocktake_line_del', { line_id: Number(b.dataset.rm) });
        await reloadLines();
      } catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  function applySession() {
    const diffs = lines.filter(l => Math.abs(Number(l.counted_qty) - Number(l.system_qty)) > 0.0005);
    const val = lines.reduce((s, l) => s + (Number(l.counted_qty) - Number(l.system_qty)) * Number(l.cost || 0), 0);
    A.confirmBox('اعتماد الجرد',
      'هيتم ترحيل ' + diffs.length + ' فرق للمخزون بقيمة ' + A.money(val) + ' ج.م، وبعدها الجلسة تتقفل ومش هينفع تتعدل. تأكد؟',
      'اعتمد وارحّل', async () => {
        try {
          const r = await A.api('stocktake_apply', { id: curId });
          A.toast('اتعمد الجرد — اترحّل ' + r.adjusted + ' فرق بقيمة ' + A.money(r.value), 'ok');
          await A.refreshCatalog(true);
          A.go('stocktake');
        } catch (e) { A.toast(e.message, 'bad'); }
      });
  }

  async function printSheet(id) {
    let s, ls;
    try {
      const r = await A.api('stocktake_get', { id: id });
      s = r.session; ls = r.lines || [];
    } catch (e) { A.toast(e.message, 'bad'); return; }
    const diffs = ls.filter(l => Math.abs(Number(l.counted_qty) - Number(l.system_qty)) > 0.0005);
    const total = diffs.reduce((a, l) => a + (Number(l.counted_qty) - Number(l.system_qty)) * Number(l.cost || 0), 0);
    const rows = diffs.map(l => {
      const d = Number(l.counted_qty) - Number(l.system_qty);
      return '<tr><td>' + A.esc(l.name || '') + '</td><td class="num">' + A.esc(l.barcode || '') + '</td>' +
        '<td class="r">' + Number(l.system_qty) + '</td><td class="r">' + Number(l.counted_qty) + '</td>' +
        '<td class="r">' + (d > 0 ? '+' : '') + (Math.round(d * 1000) / 1000) + '</td>' +
        '<td class="r">' + A.money(d * Number(l.cost || 0)) + '</td></tr>';
    }).join('');
    const body =
      '<div style="font-size:12.5px">' +
      '<div style="text-align:center;margin-bottom:10px"><div style="font-size:16px;font-weight:700">فروق الجرد — جلسة رقم ' + A.esc(String(s.no)) + '</div>' +
      '<div style="color:var(--ink2);font-size:11.5px">' + A.esc(s.warehouse || '') + ' · ' + A.esc((s.created_at || '').slice(0, 16)) + ' · ' +
      (s.status === 'open' ? 'جاري (مش معتمد)' : 'معتمد ' + A.esc((s.closed_at || '').slice(0, 16))) + '</div></div>' +
      '<table class="tbl" style="width:100%"><thead><tr><th>الصنف</th><th>الباركود</th><th class="r">رصيد النظام</th>' +
      '<th class="r">المجرود</th><th class="r">الفرق</th><th class="r">قيمة الفرق</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6" style="text-align:center;color:var(--ink2)">مفيش فروق — كل الأصناف مطابقة</td></tr>') +
      '</tbody></table>' +
      '<div style="display:flex;justify-content:space-between;margin-top:12px;font-weight:700">' +
      '<span>عدد الأصناف اللي فيها فرق: ' + diffs.length + '</span><span>إجمالي قيمة الفرق: ' + A.money(total) + ' ج.م</span></div>' +
      '<div style="display:flex;justify-content:space-between;margin-top:34px;font-size:11.5px;color:var(--ink)">' +
      '<span>أمين المخزن: ..............................</span><span>المراجع: ..............................</span><span>المدير: ..............................</span></div>' +
      '</div>';
    const m = A.modal({
      title: 'طباعة فروق الجرد', size: 'wide',
      body: body,
      footer: '<button class="btn pri" data-p>طباعة / PDF</button><button class="btn" data-c>إغلاق</button>',
      onMount: (el, close) => {
        el.querySelector('[data-c]').onclick = close;
        el.querySelector('[data-p]').onclick = () => window.print();
      }
    });
    return m;
  }

  A.views.stocktake = render;
})();
