/* ==========================================================================
   استيراد الأصناف من Excel / CSV / PDF مع شاشة معاينة قبل الحفظ
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let parsed = null;

  const FIELDS = [
    ['name', 'اسم الصنف'], ['code', 'كود الصنف'], ['section', 'القسم'], ['unit', 'الوحدة'],
    ['wholesale', 'سعر الجملة'], ['half', 'نصف الجملة'], ['retail', 'سعر القطاعي'],
    ['cost', 'سعر التكلفة'], ['qty', 'الكمية'], ['barcode', 'الباركود'], ['weighed', 'بالكيلو']
  ];

  // عناوين الأعمدة المتوقعة — لو السيرفر ماطابقش عمود، بنطابقه من هنا
  const HINTS = {
    name: ['اسم الصنف', 'الصنف', 'الاسم', 'اسم المنتج', 'name', 'item', 'itemname', 'product'],
    code: ['كود الصنف', 'كود المنتج', 'الكود', 'كود', 'code', 'itemcode', 'sku'],
    section: ['القسم', 'قسم', 'section', 'category'],
    unit: ['الوحدة', 'وحدة', 'unit', 'uom'],
    wholesale: ['سعر الجملة', 'الجملة', 'wholesale', 'wholesaleprice'],
    half: ['نصف الجملة', 'نصف', 'half'],
    retail: ['سعر القطاعي', 'القطاعي', 'قطاعي', 'سعر البيع', 'retail', 'price'],
    cost: ['سعر التكلفة', 'التكلفة', 'تكلفة', 'cost', 'costprice'],
    qty: ['الكمية', 'كمية', 'الرصيد', 'qty', 'quantity', 'stock'],
    barcode: ['الباركود', 'باركود', 'barcode', 'ean'],
    weighed: ['بالكيلو', 'بالوزن', 'كيلو', 'وزن', 'weighed', 'weight', 'byweight']
  };

  function num(v) {
    const s = String(v == null ? '' : v).replace(/[٬,\s]/g, '').replace(/٫/g, '.');
    const m = s.match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : 0;
  }

  // نعم/لا أو 1/0 — وأي حاجة تانية معناها إن العمود مش متحدد
  function bool(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s) return null;
    if (['1', 'نعم', 'yes', 'y', 'true', 'كيلو', 'بالكيلو', 'بالوزن', '✓', 'صح'].indexOf(s) >= 0) return true;
    if (['0', 'لا', 'no', 'n', 'false', 'قطعة', 'قطعه', '✗', 'خطأ'].indexOf(s) >= 0) return false;
    return null;
  }

  // توحيد شكل عنوان العمود: همزات/تاء مربوطة/مسافات/شرطات
  function normHead(h) {
    return String(h == null ? '' : h)
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[\s_\-.:()\/\\]+/g, '')
      .toLowerCase();
  }

  // الأعمدة الجديدة (الكود/التكلفة/بالكيلو) مش معروفة للسيرفر، فبنكمل مطابقتها من عنوان العمود
  function normalizeMapping() {
    const map = Object.assign({}, parsed.mapping || {});
    const heads = (parsed.header || []).map(normHead);
    FIELDS.forEach(f => {
      const k = f[0];
      if (!(typeof map[k] === 'number' && map[k] >= 0)) map[k] = -1;
    });
    const used = () => Object.keys(map).map(k => map[k]);
    const free = i => used().indexOf(i) < 0;
    // ١) مطابقة كاملة للعنوان
    FIELDS.forEach(f => {
      const k = f[0];
      if (map[k] !== -1) return;
      const hints = (HINTS[k] || []).map(normHead);
      for (let i = 0; i < heads.length; i++) {
        if (heads[i] && hints.indexOf(heads[i]) >= 0 && free(i)) { map[k] = i; return; }
      }
    });
    // ٢) احتواء العنوان (زي «كود الصنف (اختياري)») — بكلمات من ٤ حروف على الأقل
    FIELDS.forEach(f => {
      const k = f[0];
      if (map[k] !== -1) return;
      const hints = (HINTS[k] || []).map(normHead).filter(h => h.length >= 4);
      for (let i = 0; i < heads.length; i++) {
        if (!heads[i] || !free(i)) continue;
        if (hints.some(h => heads[i].indexOf(h) >= 0)) { map[k] = i; return; }
      }
    });
    parsed.mapping = map;
  }

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>استيراد الأصناف</h2><span class="sub">من Excel (xlsx) أو CSV أو PDF — بمعاينة قبل الحفظ</span></div>' +
      '<div class="card"><div class="card-b">' +
      '<div class="imp-drop" id="imp-drop">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" style="width:34px;height:34px;color:var(--ink3)"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>' +
      '<b>اختار ملف الأصناف</b>' +
      '<span style="font-size:12px;color:var(--ink3)">xlsx · csv · pdf (جدول حقيقي مش صورة ممسوحة)</span>' +
      '<input type="file" id="imp-file" accept=".xlsx,.csv,.txt,.pdf" style="display:none">' +
      '</div>' +
      '<div class="hint" style="margin-top:10px">الأعمدة المتوقعة: اسم الصنف، كود الصنف، القسم، الوحدة، سعر الجملة، نصف الجملة، القطاعي، سعر التكلفة، الكمية، الباركود، بالكيلو — مش لازم كلها.</div>' +
      '</div></div>' +
      '<div id="imp-result" style="margin-top:14px"></div>';

    const input = el.querySelector('#imp-file');
    const drop = el.querySelector('#imp-drop');
    drop.onclick = () => input.click();
    input.onchange = () => { if (input.files && input.files[0]) upload(input.files[0]); };
    ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => { if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); });
  }

  function upload(file) {
    const res = document.getElementById('imp-result');
    res.innerHTML = '<div class="card"><div class="card-b">جاري قراءة الملف…</div></div>';
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const r = await A.api('import_parse', { file_name: file.name, file_b64: reader.result });
        parsed = r;
        normalizeMapping();
        paintResult();
      } catch (e) {
        res.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">' + A.esc(e.message) + '</div></div>';
      }
    };
    reader.onerror = () => { res.innerHTML = '<div class="card"><div class="card-b" style="color:var(--red)">تعذّر قراءة الملف</div></div>'; };
    reader.readAsDataURL(file);
  }

  function buildRows() {
    const map = parsed.mapping || {};
    const raw = parsed.raw || [];
    const rows = raw.map((r, i) => {
      const g = k => (typeof map[k] === 'number' && map[k] >= 0 && r[map[k]] !== undefined) ? String(r[map[k]]) : '';
      const nm = g('name').trim();
      const retail = num(g('retail'));
      const weighed = bool(g('weighed'));
      const issues = [];
      if (!nm) issues.push('اسم الصنف ناقص');
      if (retail <= 0) issues.push('سعر القطاعي ناقص');
      const existing = (S.items || []).find(x => x.name === nm);
      if (existing) issues.push('الاسم موجود بالفعل');
      return {
        line: i + 2, name: nm, code: g('code').trim(), section: g('section').trim(), unit: g('unit').trim() || 'قطعة',
        wholesale: num(g('wholesale')), half: num(g('half')), retail: retail, cost: num(g('cost')),
        qty: num(g('qty')), barcode: g('barcode').trim(),
        weighed: weighed === true, issues: issues, warns: []
      };
    });
    // كود الصنف متكرر في نفس الملف — تنبيه في المعاينة
    const seen = {};
    rows.forEach(r => { if (r.code) seen[r.code] = (seen[r.code] || 0) + 1; });
    rows.forEach(r => { if (r.code && seen[r.code] > 1) r.warns.push('كود مكرر في الملف: ' + r.code); });
    return rows;
  }

  function paintResult() {
    const res = document.getElementById('imp-result');
    const rows = buildRows();
    const okCount = rows.filter(r => !r.issues.length).length;
    const badCount = rows.length - okCount;
    const dupCount = rows.filter(r => r.warns.length).length;
    res.innerHTML =
      '<div class="card"><div class="card-h"><h3>مطابقة الأعمدة</h3><div class="spacer"></div>' +
      '<span class="sub">' + rows.length + ' سطر — ' + okCount + ' جاهز و' + badCount + ' فيه مشكلة' + (dupCount ? ' · ' + dupCount + ' بكود مكرر' : '') + '</span></div>' +
      '<div class="card-b"><div class="imp-map">' +
      FIELDS.map(f =>
        '<div class="fld"><label>' + f[1] + '</label><select data-map="' + f[0] + '">' +
        '<option value="-1"' + (parsed.mapping[f[0]] === -1 ? ' selected' : '') + '>— بدون —</option>' +
        parsed.header.map((h, i) => '<option value="' + i + '"' + (parsed.mapping[f[0]] === i ? ' selected' : '') + '>' + A.esc(h || ('عمود ' + (i + 1))) + '</option>').join('') +
        '</select></div>').join('') +
      '</div></div></div>' +
      '<div class="card" style="margin-top:12px"><div class="card-h"><h3>معاينة قبل الحفظ</h3><div class="spacer"></div>' +
      (dupCount ? '<span class="badge warn" style="margin-inline-end:8px">فيه ' + dupCount + ' سطر بكود مكرر في الملف</span>' : '') +
      '<button class="btn pri" id="imp-save"' + (okCount ? '' : ' disabled') + '>حفظ ' + okCount + ' صنف</button></div>' +
      '<div class="tw" style="max-height:52vh;overflow:auto"><table class="tbl"><thead><tr><th>سطر</th><th>كود</th><th>الصنف</th><th>القسم</th>' +
      '<th>الوحدة</th><th class="n">جملة</th><th class="n">نصف</th><th class="n">قطاعي</th><th class="n">تكلفة</th><th class="n">كمية</th><th>باركود</th><th>كيلو</th><th>الحالة</th></tr></thead><tbody>' +
      rows.map(r =>
        '<tr class="' + (r.issues.length ? 'imp-bad' : '') + '">' +
        '<td class="num">' + r.line + '</td>' +
        '<td class="num">' + A.esc(r.code || '—') + '</td>' +
        '<td>' + A.esc(r.name || '—') + '</td><td>' + A.esc(r.section || '—') + '</td><td>' + A.esc(r.unit) + '</td>' +
        '<td class="n num">' + (r.wholesale || '') + '</td><td class="n num">' + (r.half || '') + '</td>' +
        '<td class="n num">' + (r.retail || '') + '</td><td class="n num">' + (r.cost || '') + '</td>' +
        '<td class="n num">' + (r.qty || '') + '</td><td>' + A.esc(r.barcode || '') + '</td><td>' + (r.weighed ? 'نعم' : '—') + '</td>' +
        '<td>' + (r.issues.length
          ? '<span class="badge warn">' + A.esc(r.issues.join(' · ')) + '</span>'
          : '<span class="badge ok">جاهز</span>' + (r.warns.length ? ' <span class="badge warn">' + A.esc(r.warns.join(' · ')) + '</span>' : '')) +
        '</td></tr>').join('') +
      '</tbody></table></div></div>';

    res.querySelectorAll('[data-map]').forEach(sel => sel.onchange = () => {
      parsed.mapping[sel.dataset.map] = Number(sel.value);
      paintResult();
    });
    const saveBtn = res.querySelector('#imp-save');
    if (saveBtn) saveBtn.onclick = async () => {
      const good = buildRows().filter(r => !r.issues.length);
      try {
        const r = await A.api('import_commit', { rows: good });
        A.toast('تم استيراد ' + r.created + ' صنف' + (r.skipped ? ' · اتخطى ' + r.skipped : ''), 'ok');
        await A.refreshCatalog(true);
        parsed = null;
        document.getElementById('imp-result').innerHTML =
          '<div class="card"><div class="card-b" style="font-size:13.5px;line-height:1.9">' +
          'تم حفظ <b>' + r.created + '</b> صنف في المخزون' + (r.sections ? '، واتضاف <b>' + r.sections + '</b> قسم جديد' : '') + '.' +
          (r.skipped ? '<div style="color:var(--amb)">اتخطى ' + r.skipped + ' سطر (ناقص أو مكرر).</div>' : '') +
          '<div style="margin-top:10px"><button class="btn" onclick="location.hash=\'items\'">افتح الأصناف</button></div></div></div>';
      } catch (e) { A.toast(e.message, 'bad'); }
    };
  }

  A.views.import = render;
})();
