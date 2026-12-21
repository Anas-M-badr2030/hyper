/* ==========================================================================
   الأصناف والأقسام
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  const F = { q: '', sec: 0, stock: '' };

  function sectionOptions(sel) {
    let out = '<option value="0">بدون قسم</option>';
    A.mainSections().forEach(m => {
      out += '<option value="' + m.id + '"' + (Number(sel) === m.id ? ' selected' : '') + '>' + A.esc(m.name) + '</option>';
      A.subSections(m.id).forEach(s => {
        out += '<option value="' + s.id + '"' + (Number(sel) === s.id ? ' selected' : '') + '>— ' + A.esc(s.name) + '</option>';
      });
    });
    return out;
  }

  /* ---------------------------------------------------------------- الأصناف */
  function renderItems(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الأصناف</h2><span class="sub" id="it-count"></span><div class="spacer"></div>' +
      '<button class="btn pri" id="add-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg> صنف جديد</button></div>' +
      '<div class="card" style="margin-bottom:12px"><div class="card-b" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
      '<div class="fld" style="flex:1;min-width:220px"><label>بحث</label><input type="text" id="f-q" placeholder="اسم الصنف أو الباركود أو الكود"></div>' +
      '<div class="fld" style="width:200px"><label>القسم</label><select id="f-sec"><option value="0">كل الأقسام</option>' +
      A.mainSections().map(m => '<option value="' + m.id + '">' + A.esc(m.name) + '</option>').join('') + '</select></div>' +
      '<div class="fld" style="width:170px"><label>حالة المخزون</label><select id="f-stock">' +
      '<option value="">الكل</option><option value="low">تحت حد الطلب</option><option value="out">خلصان</option><option value="ok">متوفر</option></select></div>' +
      '</div></div>' +
      '<div class="tw"><table class="tbl tbl-items"><thead><tr>' +
      '<th>الصنف</th><th>القسم</th><th>الباركود</th><th>الوحدة</th>' +
      '<th class="n">التكلفة</th><th class="n">سعر البيع</th><th class="n">الهامش</th><th class="n">الرصيد</th><th>الحالة</th><th></th>' +
      '</tr></thead><tbody id="it-body"></tbody></table></div>';

    el.querySelector('#add-item').onclick = () => itemForm(null);
    el.querySelector('#f-q').oninput = e => { F.q = e.target.value; paintItems(); };
    el.querySelector('#f-sec').onchange = e => { F.sec = Number(e.target.value); paintItems(); };
    el.querySelector('#f-stock').onchange = e => { F.stock = e.target.value; paintItems(); };
    paintItems();
    S.onCatalog = () => { if (S.view === 'items') paintItems(); };
  }

  function paintItems() {
    const body = document.getElementById('it-body');
    if (!body) return;
    const q = F.q.trim().toLowerCase();
    let list = F.sec ? A.sectionItems(F.sec) : S.items.slice();
    if (q) {
      list = list.filter(i => (i.name || '').toLowerCase().includes(q) || (i.barcode || '').includes(q) || (i.code || '').toLowerCase().includes(q));
    }
    if (F.stock === 'low') list = list.filter(i => i.qty > 0 && i.qty <= i.min_qty);
    if (F.stock === 'out') list = list.filter(i => i.qty <= 0);
    if (F.stock === 'ok') list = list.filter(i => i.qty > i.min_qty);
    list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));

    const cnt = document.getElementById('it-count');
    if (cnt) cnt.textContent = list.length + ' صنف من ' + S.items.length;

    if (!list.length) {
      body.innerHTML = '<tr><td colspan="10"><div class="empty">مفيش أصناف مطابقة للبحث</div></td></tr>';
      return;
    }
    body.innerHTML = list.map(i => {
      const isSvc = i.kind === 'service';
      const mName = A.machineName(i.machine);
      if (isSvc) {
        return '<tr data-id="' + i.id + '">' +
          '<td><div style="font-weight:500">' + A.esc(i.name) + '</div></td>' +
          '<td style="color:var(--ink2)">' + A.esc(A.sectionName(i.section_id)) + '</td>' +
          '<td class="num" style="font-size:12px;color:var(--ink2)">—</td>' +
          '<td><span class="svc-badge">' + A.esc(mName) + '</span></td>' +
          '<td class="n">—</td>' +
          '<td class="n" style="font-weight:600">' + (i.ask_amount ? 'بقيمة الفاتورة' : A.money(i.price)) + '</td>' +
          '<td class="n" style="color:var(--ink3)">—</td>' +
          '<td class="n" style="color:var(--ink3)">—</td>' +
          '<td><span class="badge info">خدمة</span></td>' +
          '<td style="white-space:nowrap"><button class="btn-icon" data-edit="' + i.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
          (A.isManager() ? '<button class="btn-icon" data-del="' + i.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' : '') +
          '</td></tr>';
      }
      const isRaw = i.kind === 'raw';
      const margin = i.price > 0 && i.cost != null ? ((i.price - i.cost) / i.price * 100) : null;
      const low = i.kind !== 'service' && i.qty <= i.min_qty;
      const badge = i.qty <= 0 ? '<span class="badge bad">خلصان</span>' : (low ? '<span class="badge warn">تحت الحد</span>' : '<span class="badge ok">متوفر</span>');
      return '<tr data-id="' + i.id + '">' +
        '<td><div style="font-weight:500">' + A.esc(i.name) + (isRaw ? ' <span class="badge">مادة خام</span>' : '') + (i.show_cashier === false ? ' <span class="badge warn">مخفي عن الكاشير</span>' : '') + (i.roles ? ' <span class="badge info">مقيّد</span>' : '') + '</div>' +
        (i.code ? '<div style="font-size:11px;color:var(--ink3)">كود ' + A.esc(i.code) + '</div>' : '') + '</td>' +
        '<td style="color:var(--ink2)">' + A.esc(A.sectionName(i.section_id)) + '</td>' +
        '<td class="num" style="font-size:12px;color:var(--ink2)">' + (i.barcode ? A.esc(i.barcode) : '—') + '</td>' +
        '<td>' + (i.weighed ? '<span class="badge info">كيلو</span>' : A.esc(i.unit)) + '</td>' +
        '<td class="n">' + (i.cost != null ? A.money(i.cost) : '—') + '</td>' +
        '<td class="n" style="font-weight:600">' + A.money(i.price) + '</td>' +
        '<td class="n" style="color:' + (margin != null && margin < 10 ? 'var(--red)' : 'var(--ink2)') + '">' + (margin != null ? margin.toFixed(0) + '%' : '—') + '</td>' +
        '<td class="n">' + A.qtyText(i, i.qty) + '</td>' +
        '<td>' + badge + '</td>' +
        '<td style="white-space:nowrap"><button class="btn-icon" data-edit="' + i.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
        (A.isManager() ? '<button class="btn-icon" data-del="' + i.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' : '') +
        '</td></tr>';
    }).join('');

    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => itemForm(A.itemById(b.dataset.edit)));
    body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const it = A.itemById(b.dataset.del);
      A.confirmBox('حذف صنف', 'هيتشال الصنف <b>' + A.esc(it.name) + '</b> من القوائم، وفواتيره القديمة تفضل زي ما هي.', 'حذف', async () => {
        try { await A.api('item_delete', { id: it.id }); await A.refreshCatalog(true); paintItems(); A.toast('تم الحذف', 'ok'); }
        catch (e) { A.toast(e.message, 'bad'); }
      });
    });
  }

  /* ------------------------------------------------------------ نموذج الصنف */
  function itemForm(item, onDone) {
    const isNew = !item;
    const d = item || { name: '', code: '', barcode: '', section_id: 0, unit: 'قطعة', weighed: false, cost: 0, price: 0, min_qty: 0 };
    const units = ['قطعة', 'علبة', 'كرتونة', 'باكيت', 'كيلو', 'جرام', 'لتر', 'متر'];
    A.modal({
      title: isNew ? 'صنف جديد' : 'تعديل صنف',
      body:
        '<div class="grid g2">' +
        '<div class="fld" style="grid-column:1/-1"><label>اسم الصنف <span class="req">*</span></label><input type="text" id="f-name" value="' + A.esc(d.name) + '" placeholder="مثال: جبنة رومي قديم"></div>' +
        '<div class="fld"><label>القسم</label><select id="f-sel">' + sectionOptions(d.section_id) + '</select></div>' +
        '<div class="fld"><label>نوع الصنف</label><select id="f-kind">' +
        '<option value="stock"' + ((d.kind || 'stock') === 'stock' ? ' selected' : '') + '>صنف مخزون</option>' +
        '<option value="service"' + (d.kind === 'service' ? ' selected' : '') + '>خدمة مدفوعات (فوري/مكسب)</option>' +
        '<option value="raw"' + (d.kind === 'raw' ? ' selected' : '') + '>مادة خام للتصنيع (في المخزن فقط)</option>' +
        '</select></div>' +
        '<div class="fld" id="wrap-show" style="grid-column:1/-1"><label style="display:flex;align-items:center;gap:8px;font-size:13px">' +
        '<input type="checkbox" id="f-show" ' + (d.show_cashier === false ? '' : 'checked') + ' style="width:17px;height:17px"> يظهر على الكاشير (لو مقفول: يبقى في المخزن والتقارير بس ومش للبيع)</label></div>' +
        '<div class="fld" id="wrap-roles"><label>مين يشوف الصنف ويبيعه</label><select id="f-roles">' +
        '<option value=""' + (!d.roles ? ' selected' : '') + '>كل المستخدمين</option>' +
        '<option value="owner,manager"' + (d.roles === 'owner,manager' ? ' selected' : '') + '>المدير وصاحب النشاط فقط</option>' +
        '</select></div>' +
        '<div class="fld" id="wrap-machine" style="display:none"><label>المكنة</label><select id="f-machine">' +
        A.machines().map(m => '<option value="' + A.esc(m.code) + '"' + (d.machine === m.code ? ' selected' : '') + '>' + A.esc(m.name) + '</option>').join('') +
        '</select></div>' +
        '<div class="fld"><label>الوحدة</label><select id="f-unit">' +
        units.map(u => '<option' + (u === d.unit ? ' selected' : '') + '>' + u + '</option>').join('') + '</select></div>' +
        '<div class="fld" id="wrap-ask" style="display:none;grid-column:1/-1"><label style="display:flex;align-items:center;gap:8px;font-size:13px">' +
        '<input type="checkbox" id="f-ask" ' + (d.ask_amount ? 'checked' : '') + ' style="width:17px;height:17px"> الموظف يدخل قيمة الفاتورة عند البيع (كهرباء/مياه/غاز/خدمات)</label></div>' +
        '<div class="fld"><label>الباركود</label><div style="display:flex;gap:6px"><input type="text" id="f-bar" value="' + A.esc(d.barcode || '') + '" placeholder="امسح الباركود أو اكتبه">' +
        '<button class="btn" id="f-gen" type="button" title="توليد باركود">توليد</button></div></div>' +
        '<div class="fld"><label>كود الصنف (اختياري)</label><input type="text" id="f-code" value="' + A.esc(d.code || '') + '" placeholder="يُستخدم في باركود الميزان"></div>' +
        '</div>' +
        '<label style="display:flex;align-items:center;gap:8px;margin:14px 0 4px;font-size:13px">' +
        '<input type="checkbox" id="f-weighed" ' + (d.weighed ? 'checked' : '') + ' style="width:17px;height:17px"> صنف بالوزن (يُباع بالجرام وسعره للكيلو)</label>' +
        '<div class="hint" id="w-hint" ' + (d.weighed ? '' : 'hidden') + '>الكاشير هيدخل الوزن بالجرام، والحساب بسعر الكيلو. باركود الميزان بيتقرأ تلقائي.</div>' +
        '<div class="grid g3" style="margin-top:12px">' +
        '<div class="fld"><label>سعر التكلفة</label><input type="text" inputmode="decimal" id="f-cost" value="' + (d.cost || 0) + '"></div>' +
        '<div class="fld"><label>سعر البيع <span class="req">*</span></label><input type="text" inputmode="decimal" id="f-price" value="' + (d.price || 0) + '"></div>' +
        '<div class="fld"><label>حد الطلب</label><input type="text" inputmode="decimal" id="f-min" value="' + (d.min_qty || 0) + '"></div>' +
        '<div class="fld"><label>تاريخ الصلاحية (اختياري)</label><input type="date" id="f-expiry" value="' + A.esc((d.expiry_date || '').slice(0, 10)) + '"></div>' +
        '<div class="fld"><label>سعر عرض (اختياري)</label><input type="text" inputmode="decimal" id="f-offer" value="' + (d.offer_price || 0) + '"></div>' +
        '<div class="fld"><label>صورة الصنف</label>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
        '<span id="f-img-box" style="width:46px;height:46px;border-radius:10px;overflow:hidden;background:var(--soft-bg);border:1px solid var(--line);display:grid;place-items:center;font-size:10px;color:var(--ink3)">' +
        (d.image ? '<img src="' + A.esc(d.image) + '" style="width:100%;height:100%;object-fit:cover">' : 'مفيش') + '</span>' +
        '<input type="file" id="f-img" accept="image/*" style="display:none">' +
        '<button class="btn" id="f-img-pick" type="button">اختار صورة</button>' +
        '<button class="btn ghost" id="f-img-clear" type="button">مسح</button></div>' +
        '<div class="hint">الصورة بتتصغّر تلقائي وبتتحفظ جوه الموقع.</div></div>' +
        '</div>' +
        (isNew ? '<div class="fld" style="margin-top:12px"><label>الرصيد الافتتاحي</label><input type="text" inputmode="decimal" id="f-open" value="0"></div>' : '') +
        '<div class="hint" id="f-margin" style="margin-top:10px"></div>' +
        (isNew ? '' : '<div class="card" style="margin-top:14px"><div class="card-h"><h3>وحدات البيع والشراء</h3>' +
          '<div class="spacer"></div><button class="btn ghost" id="f-unit-add" style="font-size:11.5px;padding:4px 10px">+ وحدة</button></div>' +
          '<div id="f-units" style="padding:4px 0"></div>' +
          '<div class="hint" style="padding:0 14px 12px">مثال: كرتونة = ١٢ قطعة بسعر ١٢٠ ج.م. الكاشير يختار الوحدة وقت البيع، والمخزون بيتخصم بالقطعة.</div></div>'),
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const kindSel = el.querySelector('#f-kind');
        const syncKind = () => {
          const svc = kindSel.value === 'service';
          const raw = kindSel.value === 'raw';
          el.querySelector('#wrap-machine').style.display = svc ? '' : 'none';
          el.querySelector('#wrap-ask').style.display = svc ? '' : 'none';
          el.querySelector('#f-weighed').disabled = svc || raw;
          const hint = el.querySelector('#w-hint');
          if (raw && hint) { hint.hidden = false; hint.textContent = 'مادة خام للتصنيع: اختار لو تظهر على الكاشير من المفتاح تحت.'; }
          if (raw) { el.querySelector('#f-show').checked = false; }
        };
        kindSel.onchange = syncKind;
        syncKind();
        const w = el.querySelector('#f-weighed');
        const upd = () => {
          el.querySelector('#w-hint').hidden = !w.checked;
          const c = A.parseNum(el.querySelector('#f-cost').value), p = A.parseNum(el.querySelector('#f-price').value);
          el.querySelector('#f-margin').textContent = p > 0 && c > 0
            ? 'الهامش: ' + A.money(p - c) + ' ج.م (' + (((p - c) / p) * 100).toFixed(1) + '%)'
            : '';
        };
        w.onchange = upd;
        el.querySelector('#f-cost').oninput = upd;
        if (!isNew) {
          const addU = el.querySelector('#f-unit-add');
          if (addU) addU.onclick = () => unitForm(d.id, null, () => loadUnits(el, d.id));
          loadUnits(el, d.id);
        }
        el.querySelector('#f-price').oninput = upd;
        el.querySelector('#f-gen').onclick = () => {
          let code = '2';
          for (let i = 0; i < 12; i++) code += Math.floor(Math.random() * 10);
          el.querySelector('#f-bar').value = code;
        };
        upd();
        el.dataset.image = d.image || '';
        const imgIn = el.querySelector('#f-img');
        const imgBox = el.querySelector('#f-img-box');
        el.querySelector('#f-img-pick').onclick = () => imgIn.click();
        el.querySelector('#f-img-clear').onclick = () => { el.dataset.image = ''; imgBox.innerHTML = 'مفيش'; };
        imgIn.onchange = async () => {
          const f = imgIn.files && imgIn.files[0];
          if (!f) return;
          imgBox.innerHTML = '…';
          try {
            const url = await A.uploadImage(f, 700);
            el.dataset.image = url;
            imgBox.innerHTML = '<img src="' + A.esc(url) + '" style="width:100%;height:100%;object-fit:cover">';
          } catch (e) { A.toast(e.message, 'bad'); imgBox.innerHTML = 'مفيش'; }
        };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const name = el.querySelector('#f-name').value.trim();
          if (!name) { A.toast('اكتب اسم الصنف', 'bad'); return; }
          const payload = {
            id: isNew ? 0 : d.id,
            name: name,
            section_id: Number(el.querySelector('#f-sel').value),
            unit: el.querySelector('#f-unit').value,
            barcode: el.querySelector('#f-bar').value.trim(),
            code: el.querySelector('#f-code').value.trim(),
            weighed: el.querySelector('#f-weighed').checked,
            cost: A.parseNum(el.querySelector('#f-cost').value),
            price: A.parseNum(el.querySelector('#f-price').value),
            min_qty: A.parseNum(el.querySelector('#f-min').value),
            expiry_date: (el.querySelector('#f-expiry') || {}).value || '',
            offer_price: A.parseNum((el.querySelector('#f-offer') || {}).value || 0),
            image: el.dataset.image || '',
            kind: el.querySelector('#f-kind').value,
            machine: el.querySelector('#f-kind').value === 'service' ? el.querySelector('#f-machine').value : '',
            ask_amount: el.querySelector('#f-kind').value === 'service' && el.querySelector('#f-ask').checked,
            roles: el.querySelector('#f-roles').value,
            show_cashier: el.querySelector('#f-show').checked
          };
          if (isNew) payload.opening_qty = A.parseNum(el.querySelector('#f-open').value);
          try {
            const saved = await A.api('item_save', payload);
            close(); await A.refreshCatalog(true);
            if (typeof onDone === 'function') { onDone(saved && saved.id ? saved.id : (payload.id || 0)); }
            else { paintItems(); }
            A.toast('تم الحفظ', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        el.querySelector('#f-name').focus();
      }
    });
  }

  /* ---------------------------------------------------------------- الأقسام */
  function renderSections(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الأقسام</h2><span class="sub">أقسام رئيسية وفرعية، وكل قسم بيظهر كزر في الكاشير</span><div class="spacer"></div>' +
      '<button class="btn pri" id="add-sec"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg> قسم جديد</button></div>' +
      '<div class="grid g3" id="sec-grid"></div>';
    el.querySelector('#add-sec').onclick = () => secForm(null, null);
    paintSections();
    S.onCatalog = () => { if (S.view === 'sections') paintSections(); };
  }

  function paintSections() {
    const host = document.getElementById('sec-grid');
    if (!host) return;
    const mains = A.mainSections();
    if (!mains.length) { host.innerHTML = '<div class="empty">مفيش أقسام بعد</div>'; return; }
    host.innerHTML = mains.map(m => {
      const subs = A.subSections(m.id);
      const count = A.sectionItems(m.id).length;
      const value = A.sectionItems(m.id).reduce((s, i) => s + (i.cost || 0) * i.qty, 0);
      return '<div class="card"><div class="card-h">' +
        '<h3 style="display:flex;align-items:center;gap:7px">' + (m.color ? '<i class="scdot" style="background:' + A.esc(m.color) + '"></i>' : '') + A.esc(m.name) + '</h3><span class="badge">' + count + ' صنف</span><div class="spacer"></div>' +
        '<button class="btn-icon" data-e="' + m.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
        '<button class="btn-icon" data-d="' + m.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
        '</div><div class="card-b">' +
        '<div class="tot"><span>قيمة المخزون بالتكلفة</span><b>' + A.money(value) + '</b></div>' +
        (subs.length
          ? '<div style="margin-top:10px;border-top:1px solid var(--line2);padding-top:8px">' + subs.map(s =>
            '<div style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:12.5px">' +
            '<span style="color:var(--ink3)">—</span><span>' + A.esc(s.name) + '</span>' +
            '<span style="color:var(--ink3);font-size:11.5px">(' + A.sectionItems(s.id).length + ')</span>' +
            '<div style="flex:1"></div>' +
            '<button class="btn-icon" data-e="' + s.id + '" style="padding:2px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="width:14px;height:14px"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
            '<button class="btn-icon" data-d="' + s.id + '" style="padding:2px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="width:14px;height:14px"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
            '</div>').join('') + '</div>'
          : '') +
        '<button class="btn ghost" data-sub="' + m.id + '" style="margin-top:8px;font-size:12px;padding:5px 8px">+ قسم فرعي</button>' +
        '</div></div>';
    }).join('');
    host.querySelectorAll('[data-e]').forEach(b => b.onclick = () => secForm(S.sections.find(s => s.id === Number(b.dataset.e)), null));
    host.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
      const s = S.sections.find(x => x.id === Number(b.dataset.d));
      A.confirmBox('حذف قسم', 'هيتشال قسم <b>' + A.esc(s.name) + '</b>. لازم يكون فاضي من الأصناف.', 'حذف', async () => {
        try { await A.api('section_delete', { id: s.id }); await A.refreshCatalog(true); paintSections(); A.toast('تم الحذف', 'ok'); }
        catch (e) { A.toast(e.message, 'bad'); }
      });
    });
    host.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => secForm(null, Number(b.dataset.sub)));
  }

  function secForm(sec, parentId) {
    const isNew = !sec;
    A.modal({
      title: isNew ? (parentId ? 'قسم فرعي جديد' : 'قسم جديد') : 'تعديل قسم',
      size: 'narrow',
      body: '<div class="fld"><label>اسم القسم <span class="req">*</span></label><input type="text" id="s-name" value="' + A.esc(sec ? sec.name : '') + '"></div>' +
        (parentId ? '<div class="hint">هيتضاف تحت: ' + A.esc(A.sectionName(parentId)) + '</div>' : '') +
        '<div class="fld" style="margin-top:10px"><label>الترتيب</label><input type="text" inputmode="numeric" id="s-sort" value="' + (sec ? sec.sort : 0) + '"></div>' +
        '<div class="fld" style="margin-top:10px"><label>لون القسم (لكروت الأصناف في الكاشير)</label>' +
        '<div style="display:flex;align-items:center;gap:8px">' +
        '<input type="color" id="s-color" value="' + A.esc((sec && sec.color) || '#0d7a52') + '" style="width:54px;height:38px;padding:3px;border-radius:9px">' +
        '<button type="button" class="btn ghost" id="s-color-clear" style="font-size:12px;padding:6px 10px">بدون لون</button>' +
        '<span id="s-color-val" style="font-size:12px;color:var(--ink3)">' + A.esc((sec && sec.color) || '—') + '</span>' +
        '</div></div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        let color = (sec && sec.color) || '';
        const ci = el.querySelector('#s-color');
        const cv = el.querySelector('#s-color-val');
        ci.oninput = () => { color = ci.value; cv.textContent = color; };
        el.querySelector('#s-color-clear').onclick = () => { color = ''; cv.textContent = '—'; };
        el.dataset.image = d.image || '';
        const imgIn = el.querySelector('#f-img');
        const imgBox = el.querySelector('#f-img-box');
        el.querySelector('#f-img-pick').onclick = () => imgIn.click();
        el.querySelector('#f-img-clear').onclick = () => { el.dataset.image = ''; imgBox.innerHTML = 'مفيش'; };
        imgIn.onchange = async () => {
          const f = imgIn.files && imgIn.files[0];
          if (!f) return;
          imgBox.innerHTML = '…';
          try {
            const url = await A.uploadImage(f, 700);
            el.dataset.image = url;
            imgBox.innerHTML = '<img src="' + A.esc(url) + '" style="width:100%;height:100%;object-fit:cover">';
          } catch (e) { A.toast(e.message, 'bad'); imgBox.innerHTML = 'مفيش'; }
        };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const name = el.querySelector('#s-name').value.trim();
          if (!name) { A.toast('اكتب اسم القسم', 'bad'); return; }
          try {
            await A.api('section_save', {
              id: isNew ? 0 : sec.id, name: name,
              parent_id: sec ? sec.parent_id : (parentId || 0),
              sort: A.parseNum(el.querySelector('#s-sort').value),
              color: color
            });
            close(); await A.refreshCatalog(true); paintSections(); A.toast('تم الحفظ', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        el.querySelector('#s-name').focus();
      }
    });
  }

  async function loadUnits(el, itemId) {
    const host = el.querySelector('#f-units');
    if (!host) return;
    let list = [];
    try { list = (await A.api('units_list', { item_id: itemId })).units || []; } catch (e) { host.innerHTML = ''; return; }
    if (!list.length) {
      host.innerHTML = '<div class="hint" style="padding:6px 14px">مفيش وحدات إضافية — الصنف بيتباع بالوحدة الأساسية بس</div>';
      return;
    }
    host.innerHTML = '<table class="tbl"><thead><tr><th>الوحدة</th><th class="n">تساوي كام</th><th class="n">سعر البيع</th><th>الباركود</th><th></th></tr></thead><tbody>' +
      list.map(u => '<tr><td>' + A.esc(u.name) + '</td>' +
        '<td class="n num">' + u.factor + '</td>' +
        '<td class="n num">' + A.money(u.price) + '</td>' +
        '<td class="num" style="font-size:11.5px">' + A.esc(u.barcode || '—') + '</td>' +
        '<td style="white-space:nowrap"><button class="btn ghost" data-ue="' + u.id + '" style="font-size:11px;padding:2px 7px">تعديل</button>' +
        '<button class="btn ghost" data-ud="' + u.id + '" style="font-size:11px;padding:2px 7px;color:var(--red)">حذف</button></td></tr>').join('') +
      '</tbody></table>';
    host.querySelectorAll('[data-ue]').forEach(b => b.onclick = () => {
      const u = list.find(x => Number(x.id) === Number(b.dataset.ue));
      unitForm(itemId, u, () => loadUnits(el, itemId));
    });
    host.querySelectorAll('[data-ud]').forEach(b => b.onclick = async () => {
      try { await A.api('unit_delete', { id: Number(b.dataset.ud) }); loadUnits(el, itemId); } catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  function unitForm(itemId, u, done) {
    const isEdit = !!u;
    A.modal({
      title: isEdit ? 'تعديل وحدة' : 'وحدة جديدة', size: 'narrow',
      body: '<div class="fld"><label>اسم الوحدة</label><input type="text" id="uu-name" value="' + A.esc(u ? u.name : '') + '" placeholder="كرتونة / دستة / شيكارة"></div>' +
        '<div class="grid g2" style="margin-top:10px">' +
        '<div class="fld"><label>تساوي كام من الوحدة الأساسية</label><input type="text" inputmode="decimal" id="uu-factor" value="' + (u ? u.factor : 12) + '"></div>' +
        '<div class="fld"><label>سعر البيع للوحدة</label><input type="text" inputmode="decimal" id="uu-price" value="' + (u ? u.price : 0) + '"></div>' +
        '</div>' +
        '<div class="fld" style="margin-top:10px"><label>باركود الوحدة (اختياري)</label><input type="text" id="uu-bar" value="' + A.esc(u ? (u.barcode || '') : '') + '"></div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.dataset.image = d.image || '';
        const imgIn = el.querySelector('#f-img');
        const imgBox = el.querySelector('#f-img-box');
        el.querySelector('#f-img-pick').onclick = () => imgIn.click();
        el.querySelector('#f-img-clear').onclick = () => { el.dataset.image = ''; imgBox.innerHTML = 'مفيش'; };
        imgIn.onchange = async () => {
          const f = imgIn.files && imgIn.files[0];
          if (!f) return;
          imgBox.innerHTML = '…';
          try {
            const url = await A.uploadImage(f, 700);
            el.dataset.image = url;
            imgBox.innerHTML = '<img src="' + A.esc(url) + '" style="width:100%;height:100%;object-fit:cover">';
          } catch (e) { A.toast(e.message, 'bad'); imgBox.innerHTML = 'مفيش'; }
        };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('unit_save', {
              id: isEdit ? u.id : 0, item_id: itemId,
              name: el.querySelector('#uu-name').value.trim(),
              factor: A.parseNum(el.querySelector('#uu-factor').value),
              price: A.parseNum(el.querySelector('#uu-price').value),
              barcode: el.querySelector('#uu-bar').value.trim()
            });
            close(); A.toast('اتحفظت الوحدة', 'ok');
            if (done) done();
            A.refreshCatalog(true);
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  A.itemForm = itemForm;
  A.views.items = renderItems;
  A.views.sections = renderSections;
})();
