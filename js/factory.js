/* ==========================================================================
   المصنع والكوفي كورنر: وصفات التصنيع، تشغيل الإنتاج، المنتجات المصنّعة،
   المكونات، وسجل التصنيع (تعديل/حذف/ترحيل تالف)
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let recipes = [], prods = [], products = [], tab = 'all', groups = [], srcWh = 0;
  const F = { cq: '', pq: '' };

  function render(el) {
    if (!srcWh) srcWh = A.mfgWh();
    el.innerHTML =
      '<div class="page-head"><h2>التصنيع</h2><span class="sub">أقسام التصنيع ووصفاتها — المنتج النهائي بيدخل مخزن البيع ويظهر على الكاشير</span>' +
      '<div class="spacer"></div>' +
      '<div class="fld" style="width:200px;margin:0"><label>الصرف من مخزن</label>' +
      '<select id="f-wh">' + A.warehouses().map(w => '<option value="' + w.id + '"' + (Number(srcWh) === Number(w.id) ? ' selected' : '') + '>' + A.esc(w.name) + '</option>').join('') + '</select></div>' +
      '<button class="btn" id="f-sec">+ قسم تصنيع</button>' +
      '<button class="btn" id="f-newprod">+ منتج مصنّع</button>' +
      '<button class="btn pri" id="f-new">+ وصفة جديدة</button></div>' +
      '<div class="rep-tabs" id="f-tabs"></div>' +
      '<div id="f-list"></div>' +

      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>المنتجات المصنّعة</h3>' +
      '<div class="spacer"></div>' +
      '<div class="fld" style="width:230px;margin:0"><input type="text" id="f-pq" style="text-align:right" placeholder="بحث باسم المنتج" value="' + A.esc(F.pq) + '"></div></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>المنتج</th><th>القسم</th><th class="n">الكمية في مخزن البيع</th>' +
      '<th class="n">الدفعات</th><th>أقرب صلاحية</th><th class="n">منتهي</th><th class="n">سعر البيع</th><th>إجراءات</th></tr></thead>' +
      '<tbody id="f-prods"></tbody></table></div></div>' +

      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>المكونات</h3>' +
      '<div class="spacer"></div>' +
      '<div class="fld" style="width:230px;margin:0"><input type="text" id="f-cq" style="text-align:right" placeholder="بحث باسم المكون أو الباركود" value="' + A.esc(F.cq) + '"></div></div>' +
      '<div class="tw" style="max-height:420px;overflow:auto"><table class="tbl"><thead><tr><th>المكوّن</th><th>القسم</th>' +
      '<th class="n">المتاح في ' + A.esc(A.whName(srcWh)) + '</th><th class="n">التكلفة</th><th class="n">حد الطلب</th></tr></thead>' +
      '<tbody id="f-comps"></tbody></table></div></div>' +

      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>سجل التصنيع</h3>' +
      '<div class="spacer"></div><span class="sub">كل تشغيلة بدفعة وكمية وصلاحية — تعديل أو حذف أو ترحيل تالف</span></div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>رقم</th><th>المنتج</th><th class="n">الكمية</th><th class="n">المتبقي</th>' +
      '<th>الصلاحية</th><th class="n">تكلفة المكونات</th><th>صرف من</th><th>بواسطة</th><th>التاريخ</th><th>إجراءات</th></tr></thead>' +
      '<tbody id="f-hist"></tbody></table></div></div>';

    el.querySelector('#f-wh').onchange = e => { srcWh = Number(e.target.value); load(); };
    el.querySelector('#f-new').onclick = () => recipeForm(null);
    el.querySelector('#f-sec').onclick = addManufacturingSection;
    el.querySelector('#f-newprod').onclick = () => A.itemForm(null, id => {
      if (!id) { load(); return; }
      const it = (S.items || []).find(x => Number(x.id) === Number(id));
      if (!it) { load(); return; }
      recipeForm({ id: 0, item_id: it.id, name: it.name, qty_out: 1, price: it.price, components: [] });
    });
    el.querySelector('#f-pq').oninput = e => { F.pq = e.target.value; paintProducts(); };
    el.querySelector('#f-cq').oninput = e => { F.cq = e.target.value; paintComponents(); };
    load();
    S.onCatalog = () => { if (S.view === 'factory') load(); };
  }

  async function load() {
    try {
      recipes = (await A.api('recipes_list', { warehouse_id: srcWh })).recipes || [];
      prods = (await A.api('productions_list', {})).productions || [];
      products = (await A.api('factory_products', {})).products || [];
      const man = (S.sections || []).find(x => (x.name || '').indexOf('التصنيع') >= 0 && !x.parent_id);
      groups = man ? A.subSections(man.id) : [];
      paintTabs();
      paint();
      paintProducts();
      paintComponents();
    } catch (e) { A.toast(e.message, 'bad'); }
  }

  function paintTabs() {
    const host = document.getElementById('f-tabs');
    if (!host) return;
    const list = [{ id: 'all', name: 'كل الوصفات' }].concat(groups.map(g => ({ id: String(g.id), name: g.name })));
    host.innerHTML = list.map(g => '<button data-f="' + g.id + '"' + (tab === g.id ? ' class="on"' : '') + '>' + A.esc(g.name) + '</button>').join('');
    host.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { tab = b.dataset.f; paintTabs(); paint(); });
  }

  function addManufacturingSection() {
    A.modal({
      title: 'قسم تصنيع جديد', size: 'narrow',
      body: '<div class="fld"><label>اسم القسم <span class="req">*</span></label>' +
        '<input type="text" id="ms-name" placeholder="تصنيع ألبان / حلويات / ميكسات"></div>' +
        '<div class="hint">هيتضاف جوه «التصنيع»، وتقدر تحط جواه وصفات بخاماتها.</div>',
      footer: '<button class="btn pri" data-ok>إضافة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const name = el.querySelector('#ms-name').value.trim();
          if (!name) { A.toast('اكتب اسم القسم', 'bad'); return; }
          const man = (S.sections || []).find(x => (x.name || '').indexOf('التصنيع') >= 0 && !x.parent_id);
          if (!man) { A.toast('قسم التصنيع الرئيسي مش موجود', 'bad'); return; }
          try {
            await A.api('section_save', { id: 0, name: name, parent_id: man.id, sort: 50, color: '' });
            close(); await A.refreshCatalog(true); load(); A.toast('تم إضافة القسم', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        el.querySelector('#ms-name').focus();
      }
    });
  }

  function cardHtml(r) {
    return '<div class="card"><div class="card-h"><h3 style="font-size:14px">' + A.esc(r.name) + '</h3>' +
      '<div class="spacer"></div><span class="badge">' + A.esc(r.section || 'بدون قسم') + '</span></div>' +
      '<div class="card-b">' +
      '<div class="tot"><span>تكلفة الوحدة</span><b>' + A.money(r.cost) + '</b></div>' +
      '<div class="tot"><span>سعر البيع</span><b>' + A.money(r.price) + '</b></div>' +
      '<div class="tot"><span>الهامش</span><b style="color:var(--g2)">' + (r.price > 0 ? Math.round((r.price - r.cost) / r.price * 100) : 0) + '٪</b></div>' +
      '<div style="margin-top:8px;border-top:1px solid var(--line2);padding-top:6px;font-size:12px;color:var(--ink2)">المكونات</div>' +
      '<div style="font-size:12px;color:var(--ink2);line-height:1.9">' + r.components.map(c =>
        '• ' + A.esc(c.name) + ' <b>' + c.qty + '</b> ' + A.esc(c.unit) + ' <span style="color:var(--ink3)">(متاح ' + c.available + ')</span>').join('<br>') + '</div>' +
      '<div class="hint" style="margin-top:6px">يكفي لتصنيع ' + r.can_make + ' وحدة من ' + A.esc(A.whName(srcWh)) + '</div>' +
      '<div style="display:flex;gap:6px;margin-top:10px">' +
      '<button class="btn pri" data-run="' + r.id + '" style="flex:1;justify-content:center;font-size:12.5px">تشغيل إنتاج</button>' +
      '<button class="btn" data-edit="' + r.id + '" style="font-size:12.5px">تعديل</button>' +
      '</div></div></div>';
  }

  function paint() {
    const host = document.getElementById('f-list');
    if (host) {
      const list = recipes.filter(r => tab === 'all' ? true : String(r.section_id) === String(tab));
      if (!list.length) {
        host.innerHTML = '<div class="card"><div class="card-b"><div class="empty">مفيش وصفات في القسم ده — اضغط «وصفة جديدة»</div></div></div>';
      } else if (tab === 'all' && groups.length) {
        const used = {};
        let html = groups.map(g => {
          const sub = list.filter(r => String(r.section_id) === String(g.id));
          if (!sub.length) { return ''; }
          sub.forEach(r => { used[r.id] = true; });
          return '<div class="man-group"><div class="man-head"><i class="scdot" style="background:' + A.esc(g.color || '#0d3b2e') + '"></i>' +
            '<b>' + A.esc(g.name) + '</b><span class="sub">' + sub.length + ' وصفة</span></div>' +
            '<div class="grid g3">' + sub.map(cardHtml).join('') + '</div></div>';
        }).join('');
        const rest = list.filter(r => !used[r.id]);
        if (rest.length) {
          html += '<div class="man-group"><div class="man-head"><b>بدون قسم تصنيع</b><span class="sub">' + rest.length + ' وصفة</span></div>' +
            '<div class="grid g3">' + rest.map(cardHtml).join('') + '</div></div>';
        }
        host.innerHTML = html;
      } else {
        host.innerHTML = '<div class="grid g3">' + list.map(cardHtml).join('') + '</div>';
      }
      host.querySelectorAll('[data-run]').forEach(b => b.onclick = () => runForm(recipes.find(r => String(r.id) === b.dataset.run)));
      host.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => recipeForm(recipes.find(r => String(r.id) === b.dataset.edit)));
    }
    paintLog();
  }

  /* ------------------------------------------------ المنتجات المصنّعة */
  function paintProducts() {
    const body = document.getElementById('f-prods');
    if (!body) return;
    const q = F.pq.trim().toLowerCase();
    const list = products.filter(p => !q || String(p.name || '').toLowerCase().indexOf(q) >= 0);
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="8"><div class="empty">' +
        (products.length ? 'مفيش منتج بالاسم ده' : 'مفيش منتجات مصنّعة — اضغط «+ منتج مصنّع»') + '</div></td></tr>';
      return;
    }
    body.innerHTML = list.map(p => {
      const exp = p.next_expiry ? p.next_expiry : (p.expiry_date || '');
      const late = exp && exp < todayIso();
      return '<tr><td><b>' + A.esc(p.name) + '</b>' +
        (p.show_cashier ? '' : '<div style="font-size:10.5px;color:var(--ink3)">مخفي عن الكاشير</div>') + '</td>' +
        '<td style="font-size:12.5px;color:var(--ink2)">' + A.esc(p.section || '—') + '</td>' +
        '<td class="n num" style="font-weight:600">' + p.qty + ' ' + A.esc(p.unit || '') + '</td>' +
        '<td class="n num">' + p.batches + '</td>' +
        '<td class="num" style="color:' + (late ? 'var(--red)' : 'var(--ink)') + '">' + (exp || '—') + '</td>' +
        '<td class="n num" style="color:' + (Number(p.expired_qty) > 0 ? 'var(--red)' : 'var(--ink3)') + '">' + (Number(p.expired_qty) > 0 ? p.expired_qty : '—') + '</td>' +
        '<td class="n num">' + A.money(p.price) + '</td>' +
        '<td><div style="display:flex;gap:5px;flex-wrap:wrap">' +
        '<button class="btn ghost" data-pedit="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)">تعديل</button>' +
        '<button class="btn ghost" data-pdel="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line);color:var(--red)">حذف</button>' +
        '<button class="btn ghost" data-pdmg="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)"' + (Number(p.qty) <= 0 ? ' disabled title="مفيش كمية في مخزن البيع"' : '') + '>ترحيل تالف</button>' +
        '</div></td></tr>';
    }).join('');
    body.querySelectorAll('[data-pedit]').forEach(b => b.onclick = () => {
      const p = products.find(x => String(x.id) === b.dataset.pedit);
      const it = (S.items || []).find(x => Number(x.id) === Number(p.id));
      if (!it) { A.toast('الصنف مش موجود في الكتالوج', 'bad'); return; }
      A.itemForm(it, () => { load(); });
    });
    body.querySelectorAll('[data-pdel]').forEach(b => b.onclick = () => deleteProduct(products.find(x => String(x.id) === b.dataset.pdel)));
    body.querySelectorAll('[data-pdmg]').forEach(b => b.onclick = () => damageProduct(products.find(x => String(x.id) === b.dataset.pdmg)));
  }

  function deleteProduct(p) {
    if (!p) return;
    A.modal({
      title: 'حذف منتج مصنّع', size: 'narrow',
      body: '<div class="tot"><span>المنتج</span><b>' + A.esc(p.name) + '</b></div>' +
        '<div class="tot" style="margin-top:6px"><span>الكمية الحالية</span><b>' + p.qty + '</b></div>' +
        '<div class="hint" style="margin-top:10px">الحذف بيخفي المنتج من الكاشير والقوائم. حركات المخزون القديمة بتفضل في السجل.</div>',
      footer: '<button class="btn pri" data-ok style="background:var(--red);border-color:var(--red)">حذف</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('item_delete', { id: p.id });
            close(); await A.refreshCatalog(true); load(); A.toast('تم الحذف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function damageProduct(p) {
    if (!p) return;
    A.modal({
      title: 'ترحيل تالف — ' + p.name, size: 'narrow',
      body: '<div class="tot"><span>المتاح في مخزن البيع</span><b>' + p.qty + ' ' + A.esc(p.unit || '') + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية التالفة</label>' +
        '<input type="text" inputmode="decimal" id="dm-qty" value="' + p.qty + '" style="font-size:20px;text-align:center"></div>' +
        '<div class="fld"><label>ملاحظة (اختياري)</label><input type="text" id="dm-note" placeholder="مثال: انتهت صلاحية الدفعة"></div>' +
        '<div class="hint">الكمية بتتخصم من مخزن البيع ومن أقرب دفعة، وبتتسجل في تقرير التالف.</div>',
      footer: '<button class="btn pri" data-ok>ترحيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const qty = A.parseNum(el.querySelector('#dm-qty').value);
          if (!(qty > 0)) { A.toast('اكتب الكمية', 'bad'); return; }
          try {
            await A.api('factory_damage_item', { item_id: p.id, qty: qty, note: el.querySelector('#dm-note').value.trim() });
            close(); await A.refreshCatalog(true); load(); A.toast('تم ترحيل ' + qty + ' تالف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  /* ------------------------------------------------------- المكونات */
  function paintComponents() {
    const body = document.getElementById('f-comps');
    if (!body) return;
    const q = F.cq.trim().toLowerCase();
    const comps = (S.items || []).filter(i => i.kind !== 'service').filter(i => {
      if (!q) return true;
      return String(i.name || '').toLowerCase().indexOf(q) >= 0 ||
        String(i.barcode || '').indexOf(q) >= 0 || String(i.code || '').indexOf(q) >= 0;
    });
    if (!comps.length) {
      body.innerHTML = '<tr><td colspan="5"><div class="empty">مفيش مكون بالاسم ده</div></td></tr>';
      return;
    }
    body.innerHTML = comps.slice(0, 300).map(i => {
      const avail = Number((i.qty_all || {})[String(srcWh)] || 0);
      return '<tr><td><b>' + A.esc(i.name) + '</b>' + (i.barcode ? '<div style="font-size:10.5px;color:var(--ink3)" class="num">' + A.esc(i.barcode) + '</div>' : '') + '</td>' +
        '<td style="font-size:12.5px;color:var(--ink2)">' + A.esc(sectionName(i.section_id)) + '</td>' +
        '<td class="n num" style="font-weight:600;color:' + (avail <= 0 ? 'var(--red)' : 'var(--ink)') + '">' + avail + ' ' + A.esc(i.unit || '') + '</td>' +
        '<td class="n num">' + A.money(i.cost) + '</td>' +
        '<td class="n num">' + (Number(i.min_qty) || 0) + '</td></tr>';
    }).join('');
  }

  function sectionName(id) {
    const s = (S.sections || []).find(x => Number(x.id) === Number(id));
    return s ? s.name : '—';
  }

  function todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* -------------------------------------------------- سجل التصنيع */
  function paintLog() {
    const hist = document.getElementById('f-hist');
    if (!hist) return;
    if (!prods.length) {
      hist.innerHTML = '<tr><td colspan="10"><div class="empty">مفيش عمليات تصنيع</div></td></tr>';
      return;
    }
    hist.innerHTML = prods.map(p =>
      '<tr><td class="num">' + p.no + '</td><td>' + A.esc(p.name) + '</td><td class="n num">' + p.qty + '</td>' +
      '<td class="n num" style="color:' + (Number(p.left) <= 0 ? 'var(--ink3)' : 'var(--ink)') + '">' + (Number(p.left) > 0 ? p.left : 'خلصت') + '</td>' +
      '<td class="num">' + A.esc((p.expiry_date || '').slice(0, 10) || '—') + '</td>' +
      '<td class="n num">' + A.money(p.cost) + '</td><td>' + A.esc(p.warehouse || '—') + '</td>' +
      '<td>' + A.esc(p.user || '') + '</td>' +
      '<td>' + A.esc((p.created_at || '').slice(0, 16)) + '</td>' +
      '<td><div style="display:flex;gap:5px;flex-wrap:wrap">' +
      '<button class="btn ghost" data-ledit="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)"' + (p.sold_out ? ' disabled title="اتصرف من الدفعة"' : '') + '>تعديل</button>' +
      '<button class="btn ghost" data-ldel="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line);color:var(--red)"' + (p.sold_out ? ' disabled title="اتصرف من الدفعة"' : '') + '>حذف</button>' +
      '<button class="btn ghost" data-ldmg="' + p.id + '" style="font-size:11.5px;padding:4px 8px;border:1px solid var(--line)"' + (Number(p.left) <= 0 ? ' disabled' : '') + '>ترحيل تالف</button>' +
      '</div></td></tr>').join('');
    hist.querySelectorAll('[data-ledit]').forEach(b => b.onclick = () => editProduction(prods.find(x => String(x.id) === b.dataset.ledit)));
    hist.querySelectorAll('[data-ldel]').forEach(b => b.onclick = () => deleteProduction(prods.find(x => String(x.id) === b.dataset.ldel)));
    hist.querySelectorAll('[data-ldmg]').forEach(b => b.onclick = () => damageProduction(prods.find(x => String(x.id) === b.dataset.ldmg)));
  }

  function editProduction(p) {
    if (!p) return;
    A.modal({
      title: 'تعديل تشغيلة رقم ' + p.no + ' — ' + p.name, size: 'narrow',
      body: '<div class="tot"><span>الكمية الحالية</span><b>' + p.qty + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية المصنّعة</label>' +
        '<input type="text" inputmode="decimal" id="pe-qty" value="' + p.qty + '" style="font-size:22px;text-align:center"></div>' +
        '<div class="fld"><label>تاريخ انتهاء الصلاحية للدفعة</label>' +
        '<input type="date" id="pe-exp" value="' + A.esc((p.expiry_date || '').slice(0, 10)) + '"></div>' +
        '<div class="hint">لو زوّدت الكمية بيتخصم فرق المكونات من المخزن، ولو قلّلتها بترجع للمخزن. التعديل متاح طول ما الدفعة ما اتصرفش منها.</div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const qty = A.parseNum(el.querySelector('#pe-qty').value);
          if (!(qty > 0)) { A.toast('اكتب الكمية', 'bad'); return; }
          try {
            await A.api('production_update', { id: p.id, qty: qty, expiry_date: (el.querySelector('#pe-exp') || {}).value || '' });
            close(); await A.refreshCatalog(true); load(); A.toast('تم تعديل التشغيلة', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function deleteProduction(p) {
    if (!p) return;
    A.modal({
      title: 'حذف تشغيلة رقم ' + p.no, size: 'narrow',
      body: '<div class="tot"><span>المنتج</span><b>' + A.esc(p.name) + '</b></div>' +
        '<div class="tot" style="margin-top:6px"><span>الكمية</span><b>' + p.qty + '</b></div>' +
        '<div class="hint" style="margin-top:10px">الحذف بيرجّع المكونات للمخزن ويشيل الكمية الجاهزة من مخزن البيع، وبيتسجل في سجل المراجعة.</div>',
      footer: '<button class="btn pri" data-ok style="background:var(--red);border-color:var(--red)">حذف التشغيلة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            await A.api('production_delete', { id: p.id });
            close(); await A.refreshCatalog(true); load(); A.toast('تم حذف التشغيلة', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function damageProduction(p) {
    if (!p) return;
    A.modal({
      title: 'ترحيل تالف — تشغيلة رقم ' + p.no, size: 'narrow',
      body: '<div class="tot"><span>المتبقي من الدفعة</span><b>' + p.left + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية التالفة</label>' +
        '<input type="text" inputmode="decimal" id="pd-qty" value="' + p.left + '" style="font-size:20px;text-align:center"></div>' +
        '<div class="fld"><label>ملاحظة (اختياري)</label><input type="text" id="pd-note" placeholder="سبب التلف"></div>' +
        '<div class="hint">بتتخصم من دفعة التشغيلة دي بالتحديد وبتظهر في تقرير التالف.</div>',
      footer: '<button class="btn pri" data-ok>ترحيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          const qty = A.parseNum(el.querySelector('#pd-qty').value);
          if (!(qty > 0)) { A.toast('اكتب الكمية', 'bad'); return; }
          try {
            await A.api('production_damage', { id: p.id, qty: qty, note: el.querySelector('#pd-note').value.trim() });
            close(); await A.refreshCatalog(true); load(); A.toast('تم ترحيل ' + qty + ' تالف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function expDefault() {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function runForm(r) {
    if (!r) return;
    A.modal({
      title: 'تشغيل إنتاج — ' + r.name, size: 'narrow',
      body: '<div class="tot"><span>يكفي في ' + A.esc(A.whName(srcWh)) + '</span><b>' + r.can_make + ' وحدة</b></div>' +
        '<div class="tot" style="margin-top:6px"><span>سعر البيع على الكاشير</span><b>' + A.money(r.price) + '</b></div>' +
        '<div class="fld" style="margin-top:10px"><label>الصرف من مخزن</label>' +
        '<select id="pr-wh">' + A.warehouses().map(w => '<option value="' + w.id + '"' + (Number(srcWh) === Number(w.id) ? ' selected' : '') + '>' + A.esc(w.name) + '</option>').join('') + '</select></div>' +
        '<div class="fld" style="margin-top:10px"><label>الكمية المطلوب تصنيعها</label>' +
        '<input type="text" inputmode="decimal" id="pr-qty" value="1" style="font-size:22px;text-align:center"></div>' +
        '<div class="fld" style="margin-top:10px"><label>تاريخ انتهاء الصلاحية للدفعة دي</label>' +
        '<input type="date" id="pr-exp" value="' + expDefault() + '"></div>' +
        '<div class="hint">المكونات بتتخصم من المخزن اللي تختاره، والكمية الجاهزة بتدخل ' + A.esc(A.whName(A.cashierWh())) + ' وتظهر على الكاشير بالكمية وتاريخ الصلاحية.</div>',
      footer: '<button class="btn pri" data-ok>تشغيل</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          try {
            const res = await A.api('production_run', {
              item_id: r.item_id, qty: A.parseNum(el.querySelector('#pr-qty').value),
              warehouse_id: Number(el.querySelector('#pr-wh').value),
              expiry_date: (el.querySelector('#pr-exp') || {}).value || ''
            });
            close();
            A.toast('تم تصنيع ' + res.qty + ' — تكلفة ' + A.money(res.cost) +
              (res.expiry_date ? ' · صلاحية لحد ' + res.expiry_date : ''), 'ok');
            await A.refreshCatalog(true);
            load();
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }

  function recipeForm(r) {
    const products = (S.items || []).filter(i => i.kind !== 'service');
    const comps = (S.items || []).filter(i => i.kind !== 'service');
    let lines = r ? r.components.map(c => {
      const it = comps.find(x => x.name === c.name);
      return { component_id: it ? it.id : 0, name: c.name, qty: c.qty };
    }) : [];

    A.modal({
      title: (r && r.id) ? 'تعديل وصفة — ' + r.name : ('وصفة تصنيع — ' + (r ? r.name : 'جديدة')), size: 'wide',
      body: '<div class="grid g2">' +
        '<div class="fld"><label>المنتج الناتج</label><select id="rc-item"' + (r ? ' disabled' : '') + '>' +
        products.map(i => '<option value="' + i.id + '"' + (r && Number(r.item_id) === Number(i.id) ? ' selected' : '') + '>' + A.esc(i.name) + '</option>').join('') +
        '</select></div>' +
        '<div class="fld"><label>الكمية الناتجة من الوصفة</label><input type="text" inputmode="decimal" id="rc-qty" value="' + (r ? r.qty_out : 1) + '"></div>' +
        '<div class="fld"><label>سعر البيع للوحدة (على الكاشير)</label><input type="text" inputmode="decimal" id="rc-price" value="' + (r ? r.price : '') + '" placeholder="0" style="font-size:18px"></div>' +
        '<div class="fld"><label>الهامش المتوقع</label><div id="rc-margin" class="tot" style="margin:0"><span>سعر البيع − تكلفة المكونات</span><b>—</b></div></div>' +
        '</div>' +
        '<div class="card" style="margin-top:12px"><div class="card-h"><h3>المكونات</h3><div class="spacer"></div>' +
        '<input type="text" id="rc-comp-q" placeholder="بحث عن مكون بالاسم" style="max-width:200px;padding:7px 9px;border-radius:9px;border:1.5px solid var(--line)">' +
        '<select id="rc-comp" style="max-width:240px;padding:7px 9px;border-radius:9px;border:1.5px solid var(--line);margin-inline-start:6px">' +
        comps.map(i => '<option value="' + i.id + '">' + A.esc(i.name) + '</option>').join('') + '</select>' +
        '<button class="btn" id="rc-add" style="margin-inline-start:6px">إضافة</button></div>' +
        '<div class="tw"><table class="tbl"><thead><tr><th>المكوّن</th><th class="n" style="width:130px">الكمية</th><th></th></tr></thead><tbody id="rc-lines"></tbody></table></div></div>',
      footer: '<button class="btn pri" data-ok>حفظ الوصفة</button><button class="btn" data-no>إلغاء</button>',
      onMount: (el, close) => {
        const body = el.querySelector('#rc-lines');
        const compSel = el.querySelector('#rc-comp');
        const compQ = el.querySelector('#rc-comp-q');
        // بحث سريع فوق اختيار المكون: بيفلتر القايمة وانت بتكتب
        const filterComps = () => {
          const q = compQ.value.trim().toLowerCase();
          const keep = comps.filter(i => !q || String(i.name || '').toLowerCase().indexOf(q) >= 0 || String(i.barcode || '').indexOf(q) >= 0);
          compSel.innerHTML = keep.length
            ? keep.map(i => '<option value="' + i.id + '">' + A.esc(i.name) + '</option>').join('')
            : '<option value="">مفيش مكون بالاسم ده</option>';
        };
        compQ.oninput = filterComps;
        const paintLines = () => {
          body.innerHTML = lines.length ? lines.map((l, i) =>
            '<tr><td>' + A.esc(l.name) + '</td>' +
            '<td class="n"><input type="text" data-q="' + i + '" value="' + l.qty + '" style="width:100px;text-align:center;padding:5px"></td>' +
            '<td><button class="btn-icon" data-x="' + i + '">✕</button></td></tr>').join('')
            : '<tr><td colspan="3"><div class="empty">ضيف مكونات</div></td></tr>';
          body.querySelectorAll('[data-q]').forEach(inp => inp.onchange = () => { lines[+inp.dataset.q].qty = A.parseNum(inp.value); paintLines(); });
          body.querySelectorAll('[data-x]').forEach(bt => bt.onclick = () => { lines.splice(+bt.dataset.x, 1); paintLines(); });
          paintMargin();
        };
        const paintMargin = () => {
          const out = A.parseNum(el.querySelector('#rc-qty').value) || 1;
          const price = A.parseNum(el.querySelector('#rc-price').value);
          let cost = 0;
          lines.forEach(l => { const it = A.itemById(l.component_id); cost += Number(it ? it.cost : 0) * Number(l.qty || 0); });
          const unitCost = out > 0 ? cost / out : 0;
          const mg = price > 0 ? Math.round((price - unitCost) / price * 100) : 0;
          const box = el.querySelector('#rc-margin');
          if (box) box.innerHTML = '<span>تكلفة الوحدة ' + A.money(unitCost) + ' · سعر البيع ' + A.money(price) + '</span><b style="color:' +
            (price > 0 && price < unitCost ? 'var(--red)' : 'var(--g2)') + '">' + (price > 0 ? mg + '٪' : '—') + '</b>';
        };
        el.querySelector('#rc-qty').addEventListener('input', paintMargin);
        el.querySelector('#rc-price').addEventListener('input', paintMargin);
        el.querySelector('#rc-add').onclick = () => {
          const it = A.itemById(compSel.value);
          if (!it) { A.toast('اختار مكون من القايمة', 'bad'); return; }
          if (!lines.find(l => l.component_id === it.id)) { lines.push({ component_id: it.id, name: it.name, qty: 1 }); }
          paintLines();
        };
        el.querySelector('[data-no]').onclick = close;
        el.querySelector('[data-ok]').onclick = async () => {
          if (!lines.length) { A.toast('ضيف مكونات للوصفة', 'bad'); return; }
          try {
            await A.api('recipe_save', {
              item_id: Number(el.querySelector('#rc-item').value),
              qty_out: A.parseNum(el.querySelector('#rc-qty').value) || 1,
              price: A.parseNum(el.querySelector('#rc-price').value) || 0,
              lines: lines.map(l => ({ component_id: l.component_id, qty: l.qty }))
            });
            close(); load(); A.toast('تم حفظ الوصفة', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
        paintLines();
      }
    });
  }

  A.views.factory = render;
})();
