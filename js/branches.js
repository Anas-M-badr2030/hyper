/* ==========================================================================
   الفروع: إنشاء فرع وتغيير اسمه، وربط المخازن والموظفين بكل فرع
   ========================================================================== */
(function () {
  const A = App, S = A.S;
  let D = null;

  const ROLES = { owner: 'صاحب النشاط', manager: 'مدير', cashier: 'كاشير' };
  function roleAr(r) { return ROLES[r] || r; }

  function chip(txt, tone) {
    return '<span class="badge ' + (tone || '') + '">' + A.esc(txt) + '</span>';
  }

  function card(b) {
    const wrap = rows => '<div style="display:flex;flex-wrap:wrap;gap:6px">' + rows + '</div>';
    const whs = (b.warehouses || []).map(w => chip(w.name, 'ok')).join('') || '<span class="sub">مفيش مخازن مربوطة</span>';
    const stf = (b.staff || []).map(u => chip(u.name, u.active ? '' : 'bad')).join('') || '<span class="sub">مفيش موظفين مربوطين</span>';
    return '<div class="card" style="padding:16px 18px;display:flex;flex-direction:column;gap:11px">' +
      '<div style="display:flex;align-items:center;gap:8px">' +
      '<div style="font-size:15.5px;font-weight:600">' + A.esc(b.name) + '</div>' +
      (b.active ? '<span class="badge ok">شغّال</span>' : '<span class="badge bad">موقوف</span>') +
      '</div>' +
      '<div class="sub" style="line-height:1.7">' +
      (b.phone ? 'تليفون: ' + A.esc(b.phone) : '<span style="opacity:.6">مفيش تليفون</span>') +
      (b.address ? '<br>' + A.esc(b.address) : '') + '</div>' +
      '<div><div class="hint" style="margin-bottom:6px">المخازن</div>' + wrap(whs) + '</div>' +
      '<div><div class="hint" style="margin-bottom:6px">الموظفين</div>' + wrap(stf) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:auto;padding-top:11px;border-top:1px solid var(--line)">' +
      '<button class="btn" data-link="' + b.id + '" style="font-size:12.5px;padding:6px 12px">ربط المخازن والموظفين</button>' +
      '<button class="btn ghost" data-edit="' + b.id + '" style="font-size:12.5px;padding:6px 12px">تعديل الاسم</button>' +
      '</div></div>';
  }

  async function paint(el) {
    const host = el.querySelector('#br-grid');
    if (!host) return;
    try {
      D = await A.api('branch_list', {});
    } catch (e) {
      host.innerHTML = '<div class="card" style="padding:16px">' + A.esc(e.message || 'مش قادر أجيب الفروع') + '</div>';
      return;
    }
    host.innerHTML = (D.branches || []).map(card).join('') ||
      '<div class="card" style="padding:16px"><div class="empty">مفيش فروع لسه — ابدأ بفرع جديد</div></div>';
    host.querySelectorAll('[data-edit]').forEach(btn => {
      btn.onclick = () => edit(D.branches.filter(x => x.id === Number(btn.dataset.edit))[0], el);
    });
    host.querySelectorAll('[data-link]').forEach(btn => {
      btn.onclick = () => link(D.branches.filter(x => x.id === Number(btn.dataset.link))[0], el);
    });
  }

  function edit(b, el) {
    const isNew = !b;
    const d = b || { name: '', phone: '', address: '', active: true };
    A.modal({
      title: isNew ? 'فرع جديد' : 'تعديل الفرع',
      size: 'narrow',
      body:
        '<div class="fld"><label>اسم الفرع <span class="req">*</span></label>' +
        '<input type="text" id="br-name" value="' + A.esc(d.name) + '" placeholder="مثال: فرع فيصل"></div>' +
        '<div class="fld" style="margin-top:10px"><label>تليفون الفرع (اختياري)</label>' +
        '<input type="text" inputmode="tel" id="br-phone" value="' + A.esc(d.phone || '') + '"></div>' +
        '<div class="fld" style="margin-top:10px"><label>العنوان (اختياري)</label>' +
        '<input type="text" id="br-addr" value="' + A.esc(d.address || '') + '"></div>' +
        (isNew ? '' : '<label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:13px">' +
          '<input type="checkbox" id="br-active"' + (d.active ? ' checked' : '') + '> الفرع شغّال</label>'),
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          const name = m.querySelector('#br-name').value.trim();
          if (!name) { A.toast('اكتب اسم الفرع', 'bad'); return; }
          const payload = { id: isNew ? 0 : b.id, name: name, phone: m.querySelector('#br-phone').value.trim(), address: m.querySelector('#br-addr').value.trim() };
          const act = m.querySelector('#br-active');
          if (act) payload.active = act.checked;
          try {
            await A.api('branch_save', payload);
            close();
            A.toast(isNew ? 'اتضاف الفرع' : 'اتحفظ التعديل', 'ok');
            paint(el);
          } catch (e) { A.toast(e.message || 'مش قادر أحفظ', 'bad'); }
        };
      }
    });
  }

  function link(b, el) {
    const whs = D.warehouses || [];
    const stf = (D.staff || []).filter(u => u.active);
    const mineW = (b.warehouses || []).map(w => w.id);
    const mineU = (b.staff || []).map(u => u.id);
    const box = (kind, rows, mine, label) => {
      if (!rows.length) return '<div class="hint">مفيش ' + label + '</div>';
      return rows.map(r =>
        '<label style="display:flex;align-items:center;gap:8px;padding:7px 10px;border:1.5px solid var(--line);border-radius:10px;margin-bottom:6px;font-size:13px">' +
        '<input type="checkbox" data-' + kind + '="' + r.id + '"' + (mine.indexOf(r.id) >= 0 ? ' checked' : '') + '>' +
        '<span>' + A.esc(r.name) + '</span>' +
        (r.role ? '<span class="sub" style="margin-inline-start:auto">' + A.esc(roleAr(r.role)) + '</span>' : '') +
        '</label>').join('');
    };
    A.modal({
      title: 'ربط بـ ' + b.name,
      body:
        '<div class="hint" style="margin-bottom:6px">المخازن اللي بتتبع الفرع ده</div>' + box('wh', whs, mineW, 'مخازن') +
        '<div class="hint" style="margin:14px 0 6px">الموظفين اللي بيشتغلوا فيه</div>' + box('us', stf, mineU, 'موظفين') +
        '<div class="hint" style="margin-top:10px">اللي متشاف مش هيتشال من فرع تاني، بنربط اللي مختاره بس.</div>',
      footer: '<button class="btn pri" data-ok>حفظ الربط</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('[data-ok]').onclick = async () => {
          const pick = k => Array.from(m.querySelectorAll('[data-' + k + ']')).filter(c => c.checked).map(c => Number(c.dataset[k]));
          try {
            await A.api('branch_link', { id: b.id, warehouses: pick('wh'), users: pick('us') });
            close();
            A.toast('اتحفظ الربط', 'ok');
            paint(el);
          } catch (e) { A.toast(e.message || 'مش قادر أحفظ الربط', 'bad'); }
        };
      }
    });
  }

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>الفروع</h2><span class="sub">كل فرع بمخازنه وموظفينه — الاسم والتليفون والعنوان</span>' +
      '<div class="spacer"></div><button class="btn pri" id="br-new">+ فرع جديد</button></div>' +
      '<div id="br-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px"></div>';
    el.querySelector('#br-new').onclick = () => edit(null, el);
    paint(el);
  }

  A.views.branches = render;
})();
