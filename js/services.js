/* ==========================================================================
   الخدمات والمكنات: المكنات، كروت الشحن، وخدمات الفواتير — كلها من اللوحة
   ========================================================================== */
(function () {
  const A = App, S = A.S;

  function fmtDT(v) {
    const t = String(v || '');
    if (t.length < 16) return t;
    return t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4) + ' ' + t.slice(11, 16);
  }

  function sectionOptions(sel) {
    const out = [];
    A.mainSections().forEach(m => {
      out.push({ id: m.id, name: m.name, depth: 0 });
      A.subSections(m.id).forEach(s => {
        out.push({ id: s.id, name: s.name, depth: 1 });
        A.subSections(s.id).forEach(t => out.push({ id: t.id, name: t.name, depth: 2 }));
      });
    });
    return out.map(o => '<option value="' + o.id + '"' + (Number(sel) === Number(o.id) ? ' selected' : '') + '>' +
      (o.depth ? '— '.repeat(o.depth) : '') + A.esc(o.name) + '</option>').join('');
  }

  function defaultServiceSection() {
    const pay = A.mainSections().find(m => (m.name || '').indexOf('مدفوعات') >= 0);
    if (!pay) return (A.mainSections()[0] || {}).id || 0;
    const subs = A.subSections(pay.id);
    if (!subs.length) return pay.id;
    const inv = subs.find(s => (s.name || '').indexOf('فواتير') >= 0) || subs[0];
    const deep = A.subSections(inv.id);
    return deep.length ? deep[0].id : inv.id;
  }

  function render(el) {
    el.innerHTML =
      '<div class="page-head"><h2>خدمات المدفوعات</h2>' +
      '<span class="sub">حساب مستقل لكل خدمة دفع: رصيد، تحميل، تقفيل، وكشف حساب — مالهاش علاقة بمبيعات الهايبر ولا بأرباحه</span></div>' +
      '<div class="card"><div class="card-h"><h3>حسابات خدمات المدفوعات</h3><div class="spacer"></div>' +
      '<span class="sub" id="sv-acc-note"></span></div>' +
      '<div class="card-b"><div class="grid g3" id="sv-accounts"></div></div></div>' +
      '<div class="grid g2" style="align-items:start;margin-top:14px">' +
      '<div class="card"><div class="card-h"><h3>خدمات المدفوعات</h3><div class="spacer"></div>' +
      '<button class="btn" id="sv-mach-add" style="font-size:12px;padding:6px 10px">+ خدمة جديدة</button></div>' +
      '<div class="card-b" style="padding:0"><div id="sv-machines"></div></div></div>' +
      '<div class="card"><div class="card-h"><h3>إضافة كارت أو خدمة</h3></div><div class="card-b">' +
      '<div class="grid g2">' +
      '<div class="fld"><label>النوع</label><select id="sv-type">' +
      '<option value="card">كارت شحن بفئة ثابتة</option>' +
      '<option value="bill">فاتورة / خدمة بقيمة يدخلها الموظف</option>' +
      '</select></div>' +
      '<div class="fld"><label>خدمة الدفع</label><select id="sv-machine">' +
      A.machines().map(m => '<option value="' + A.esc(m.code) + '">' + A.esc(m.name) + '</option>').join('') +
      '</select></div>' +
      '<div class="fld"><label>القسم</label><select id="sv-section">' + sectionOptions(defaultServiceSection()) + '</select></div>' +
      '<div class="fld"><label>الفئة / القيمة (ج.م)</label><input type="text" inputmode="decimal" id="sv-price" value="50"></div>' +
      '</div>' +
      '<div class="fld" style="margin-top:10px"><label>الاسم اللي يظهر في الكاشير</label><input type="text" id="sv-name" placeholder="كارت شحن فوري 50 جنيه"></div>' +
      '<div class="hint" id="sv-hint">الاسم بيتولد تلقائي — تقدر تعدّله.</div>' +
      '<div style="margin-top:12px"><button class="btn pri" id="sv-add">إضافة</button></div>' +
      '</div></div>' +
      '</div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>طرق الدفع</h3><div class="spacer"></div>' +
      '<button class="btn" id="sv-pm-add" style="font-size:12px;padding:6px 10px">+ طريقة جديدة</button></div>' +
      '<div id="sv-pms"></div></div>' +
      '<div class="card" style="margin-top:14px"><div class="card-h"><h3>الخدمات الحالية</h3>' +
      '<div class="spacer"></div><span class="sub" id="sv-count"></span></div><div id="sv-list"></div></div>';

    el.querySelector('#sv-type').onchange = () => syncForm();
    el.querySelector('#sv-machine').onchange = () => syncForm();
    el.querySelector('#sv-price').oninput = () => syncForm(true);
    el.querySelector('#sv-add').onclick = addService;
    el.querySelector('#sv-mach-add').onclick = () => machForm(null);
    el.querySelector('#sv-pm-add').onclick = () => pmForm(null);

    function syncForm(keepName) {
      const type = el.querySelector('#sv-type').value;
      const mcode = el.querySelector('#sv-machine').value;
      const mname = A.machineName(mcode);
      const price = el.querySelector('#sv-price').value.trim();
      const nameEl = el.querySelector('#sv-name');
      const lbl = el.querySelector('#sv-price').closest('.fld');
      lbl.style.opacity = type === 'bill' ? '.45' : '1';
      el.querySelector('#sv-hint').textContent = type === 'bill'
        ? 'الموظف بيدخل قيمة الفاتورة وقت البيع، والسعر هنا بيتسجل كمرجع بس.'
        : 'الكارت بيتباع بفئة ثابتة، والاسم بيتولد تلقائي.';
      if (!keepName || !nameEl.dataset.touched) {
        nameEl.value = type === 'bill' ? ('فاتورة ' + mname) : ('كارت شحن ' + mname + ' ' + (price || '') + ' جنيه');
        nameEl.dataset.touched = '';
      }
    }
    el.querySelector('#sv-name').oninput = e => { e.target.dataset.touched = '1'; };
    syncForm();

    function paintMachines() {
      const host = el.querySelector('#sv-machines');
      const list = A.machines();
      host.innerHTML = list.length ? list.map(m =>
        '<div class="mach-row" style="padding:10px 14px">' +
        '<input type="color" value="' + A.esc(m.color || '#0d7a52') + '" data-mc="' + m.id + '" style="width:40px;height:32px;padding:2px;border-radius:8px;flex:0 0 auto">' +
        '<div style="flex:1"><div style="font-size:13px;font-weight:500">' + A.esc(m.name) + '</div>' +
        '<div style="font-size:11px;color:var(--ink3)">كود: ' + A.esc(m.code) + '</div></div>' +
        '<button class="btn-icon" data-me="' + m.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
        '<button class="btn-icon" data-md="' + m.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
        '</div>').join('') : '<div class="empty" style="padding:16px">مفيش خدمات مدفوعات — اضغط «خدمة جديدة»</div>';
      host.querySelectorAll('[data-mc]').forEach(i => {
        i.onchange = async () => {
          const m = list.find(x => String(x.id) === i.dataset.mc);
          try {
            await A.api('machine_save', { id: m.id, name: m.name, color: i.value, sort: m.sort });
            await A.refreshCatalog(true); paintMachines(); paintList(); A.toast('تم تحديث اللون', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      });
      host.querySelectorAll('[data-me]').forEach(b => b.onclick = () => machForm(list.find(x => String(x.id) === b.dataset.me)));
      host.querySelectorAll('[data-md]').forEach(b => b.onclick = () => {
        const m = list.find(x => String(x.id) === b.dataset.md);
        A.confirmBox('حذف خدمة دفع', 'هتتشال خدمة <b>' + A.esc(m.name) + '</b>. لازم مايكونش عليها خدمات أو أصناف.', 'حذف', async () => {
          try {
            await A.api('machine_delete', { id: m.id });
            await A.refreshCatalog(true); paintMachines(); paintList(); A.toast('تم الحذف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        });
      });
    }

    function machForm(m) {
      const isNew = !m;
      A.modal({
        title: isNew ? 'خدمة دفع جديدة' : 'تعديل خدمة الدفع', size: 'narrow',
        body: '<div class="fld"><label>اسم الخدمة <span class="req">*</span></label><input type="text" id="m-name" value="' + A.esc(m ? m.name : '') + '" placeholder="فوري / مكسب / ضامن"></div>' +
          '<div class="grid g2" style="margin-top:10px">' +
          '<div class="fld"><label>اللون</label><input type="color" id="m-color" value="' + A.esc((m && m.color) || '#0d7a52') + '" style="width:64px;height:40px;padding:3px;border-radius:9px"></div>' +
          '</div>' +
          '<div class="hint" style="margin-top:8px">كل خدمة ليها خزنة وحساب لوحدها: المبالغ اللي دخلت، اللي خرجت، والتقفيل.</div>',
        footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el2, close) => {
          el2.querySelector('[data-no]').onclick = close;
          el2.querySelector('[data-ok]').onclick = async () => {
            const name = el2.querySelector('#m-name').value.trim();
            if (!name) { A.toast('اكتب اسم الخدمة', 'bad'); return; }
            try {
              await A.api('machine_save', { id: isNew ? 0 : m.id, name: name, color: el2.querySelector('#m-color').value, sort: isNew ? 50 : m.sort });
              close(); await A.refreshCatalog(true); paintMachines(); paintList();
              el.querySelector('#sv-machine').innerHTML = A.machines().map(x => '<option value="' + A.esc(x.code) + '">' + A.esc(x.name) + '</option>').join('');
              A.toast('تم الحفظ', 'ok');
            } catch (e) { A.toast(e.message, 'bad'); }
          };
          el2.querySelector('#m-name').focus();
        }
      });
    }

    async function addService() {
      const type = el.querySelector('#sv-type').value;
      const name = el.querySelector('#sv-name').value.trim();
      const price = A.parseNum(el.querySelector('#sv-price').value);
      const machine = el.querySelector('#sv-machine').value;
      const section = Number(el.querySelector('#sv-section').value) || null;
      if (!name) { A.toast('اكتب الاسم', 'bad'); return; }
      if (type === 'card' && !(price > 0)) { A.toast('حدد فئة الكارت', 'bad'); return; }
      try {
        await A.api('item_save', {
          name: name, section_id: section, unit: 'قطعة', kind: 'service',
          machine: machine, price: type === 'card' ? price : price, ask_amount: type === 'bill',
          cost: 0, min_qty: 0, show_cashier: true, roles: ''
        });
        await A.refreshCatalog(true);
        el.querySelector('#sv-name').value = '';
        el.querySelector('#sv-name').dataset.touched = '';
        syncForm();
        paintList();
        A.toast('تمت الإضافة', 'ok');
      } catch (e) { A.toast(e.message, 'bad'); }
    }

    function paintList() {
      const host = el.querySelector('#sv-list');
      const svcs = S.items.filter(i => i.kind === 'service');
      el.querySelector('#sv-count').textContent = svcs.length + ' خدمة';
      if (!svcs.length) { host.innerHTML = '<div class="empty" style="padding:18px">مفيش خدمات بعد</div>'; return; }
      const byMach = {};
      svcs.forEach(i => { const k = i.machine || 'other'; (byMach[k] = byMach[k] || []).push(i); });
      host.innerHTML = Object.keys(byMach).map(code => {
        const m = A.machines().find(x => x.code === code);
        const col = (m && m.color) || '#0d7a52';
        return '<div style="border-top:1px solid var(--line2)">' +
          '<div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:var(--gs)">' +
          '<i class="scdot" style="background:' + A.esc(col) + '"></i>' +
          '<b style="font-size:12.5px">' + A.esc(A.machineName(code)) + '</b>' +
          '<span style="font-size:11.5px;color:var(--ink3)">' + byMach[code].length + ' خدمة</span></div>' +
          byMach[code].map(i =>
            '<div style="display:flex;align-items:center;gap:8px;padding:9px 14px;border-top:1px solid var(--line2)">' +
            '<div style="flex:1"><div style="font-size:13px">' + A.esc(i.name) + '</div>' +
            '<div style="font-size:11px;color:var(--ink3)">' + A.esc(A.sectionName(i.section_id) || 'بدون قسم') + '</div></div>' +
            '<div style="font-size:12.5px;color:var(--ink2);white-space:nowrap">' + (i.ask_amount ? 'بقيمة الفاتورة' : A.money(i.price) + ' ج.م') + '</div>' +
            '<button class="btn-icon" data-se="' + i.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
            '<button class="btn-icon" data-sd="' + i.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
            '</div>').join('') +
          '</div>';
      }).join('');
      host.querySelectorAll('[data-se]').forEach(b => b.onclick = () => editService(S.items.find(x => String(x.id) === b.dataset.se)));
      host.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => {
        const it = S.items.find(x => String(x.id) === b.dataset.sd);
        A.confirmBox('حذف خدمة', 'هتتشال <b>' + A.esc(it.name) + '</b> من الكاشير.', 'حذف', async () => {
          try { await A.api('item_delete', { id: it.id }); await A.refreshCatalog(true); paintList(); A.toast('تم الحذف', 'ok'); }
          catch (e) { A.toast(e.message, 'bad'); }
        });
      });
    }

    function editService(it) {
      A.modal({
        title: 'تعديل خدمة', size: 'narrow',
        body: '<div class="fld"><label>الاسم</label><input type="text" id="e-name" value="' + A.esc(it.name) + '"></div>' +
          '<div class="grid g2" style="margin-top:10px">' +
          '<div class="fld"><label>المكنة</label><select id="e-machine">' +
          A.machines().map(m => '<option value="' + A.esc(m.code) + '"' + (it.machine === m.code ? ' selected' : '') + '>' + A.esc(m.name) + '</option>').join('') + '</select></div>' +
          '<div class="fld"><label>الفئة / القيمة</label><input type="text" inputmode="decimal" id="e-price" value="' + (it.price || 0) + '"></div>' +
          '<div class="fld"><label>القسم</label><select id="e-section">' + sectionOptions(it.section_id) + '</select></div>' +
          '<div class="fld"><label>طريقة البيع</label><select id="e-ask">' +
          '<option value="0"' + (!it.ask_amount ? ' selected' : '') + '>بفئة ثابتة</option>' +
          '<option value="1"' + (it.ask_amount ? ' selected' : '') + '>بقيمة يدخلها الموظف</option>' +
          '</select></div></div>',
        footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el2, close) => {
          el2.querySelector('[data-no]').onclick = close;
          el2.querySelector('[data-ok]').onclick = async () => {
            try {
              await A.api('item_save', {
                id: it.id, name: el2.querySelector('#e-name').value.trim(), unit: it.unit || 'قطعة',
                kind: 'service', machine: el2.querySelector('#e-machine').value,
                price: A.parseNum(el2.querySelector('#e-price').value),
                section_id: Number(el2.querySelector('#e-section').value) || null,
                ask_amount: el2.querySelector('#e-ask').value === '1',
                cost: it.cost || 0, min_qty: 0, show_cashier: true, roles: it.roles || ''
              });
              close(); await A.refreshCatalog(true); paintList(); A.toast('تم الحفظ', 'ok');
            } catch (e) { A.toast(e.message, 'bad'); }
          };
        }
      });
    }

    function paintPayMethods() {
      const host = el.querySelector('#sv-pms');
      const list = A.payMethods();
      host.innerHTML = list.map(m =>
        '<div class="mach-row" style="padding:10px 14px">' +
        '<div style="flex:1"><div style="font-size:13px;font-weight:500">' + A.esc(m.name) + (m.is_cash ? ' <span class="badge ok" style="font-size:10px">أساسية</span>' : '') + '</div>' +
        '<div style="font-size:11px;color:var(--ink3)">كود: ' + A.esc(m.code) + '</div></div>' +
        '<button class="btn-icon" data-pme="' + m.id + '" title="تعديل"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16z"/></svg></button>' +
        (m.is_cash ? '' : '<button class="btn-icon" data-pmd="' + m.id + '" title="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>') +
        '</div>').join('');
      host.querySelectorAll('[data-pme]').forEach(b => b.onclick = () => pmForm(list.find(x => String(x.id) === b.dataset.pme)));
      host.querySelectorAll('[data-pmd]').forEach(b => b.onclick = () => {
        const m = list.find(x => String(x.id) === b.dataset.pmd);
        A.confirmBox('حذف طريقة دفع', 'هتتشال <b>' + A.esc(m.name) + '</b> من خانات الدفع.', 'حذف', async () => {
          try {
            await A.api('pay_method_delete', { id: m.id });
            await A.refreshCatalog(true); paintPayMethods(); A.toast('تم الحذف', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        });
      });
    }

    function pmForm(m) {
      const isNew = !m;
      A.modal({
        title: isNew ? 'طريقة دفع جديدة' : 'تعديل طريقة دفع', size: 'narrow',
        body: '<div class="fld"><label>الاسم <span class="req">*</span></label><input type="text" id="pm-name" value="' + A.esc(m ? m.name : '') + '" placeholder="محفظة / إنستاباي / فودافون كاش"></div>' +
          '<div class="hint">الاسم ده اللي الكاشير هيشوفه في خانات الدفع وفي الإيصال.</div>',
        footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el2, close) => {
          el2.querySelector('[data-no]').onclick = close;
          el2.querySelector('[data-ok]').onclick = async () => {
            const name = el2.querySelector('#pm-name').value.trim();
            if (!name) { A.toast('اكتب الاسم', 'bad'); return; }
            try {
              await A.api('pay_method_save', { id: isNew ? 0 : m.id, name: name, sort: isNew ? 50 : m.sort });
              close(); await A.refreshCatalog(true); paintPayMethods(); A.toast('تم الحفظ', 'ok');
            } catch (e) { A.toast(e.message, 'bad'); }
          };
          el2.querySelector('#pm-name').focus();
        }
      });
    }

    /* ------------------------------------------------ حسابات خدمات المدفوعات */
    async function paintAccounts() {
      const host = el.querySelector('#sv-accounts');
      if (!host) return;
      host.innerHTML = '<div class="empty" style="padding:14px">جاري التحميل…</div>';
      let d;
      try { d = await A.api('machines_accounts'); }
      catch (e) { host.innerHTML = '<div class="empty" style="padding:14px">' + A.esc(e.message) + '</div>'; return; }
      A.S.machineAccounts = d.machines || [];
      A.S.cashAccounts = d.accounts || [];
      const list = d.machines || [];
      if (!list.length) { host.innerHTML = '<div class="empty" style="padding:14px">مفيش خدمات مدفوعات</div>'; return; }
      host.innerHTML = list.map(m => {
        const lc = m.last_close;
        const diffCls = lc ? (Math.abs(lc.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') : 'var(--ink3)';
        return '<div class="card" style="border:1px solid var(--line2);box-shadow:none">' +
          '<div class="card-h" style="padding:10px 12px"><i class="scdot" style="background:' + A.esc(m.color || '#0d7a52') + '"></i>' +
          '<h3 style="font-size:14px">' + A.esc(m.name) + '</h3><div class="spacer"></div>' +
          '</div>' +
          '<div class="card-b" style="padding:12px">' +
          '<div style="font-size:11.5px;color:var(--ink3)">الرصيد الحالي</div>' +
          '<div style="font-size:26px;font-weight:700;letter-spacing:-.5px">' + A.money(m.balance) + '<small style="font-size:12px;color:var(--ink3)"> ج.م</small></div>' +
          '<div style="display:flex;gap:14px;margin-top:8px;font-size:11.5px;color:var(--ink2)">' +
          '<span>دخل اليوم <b style="color:var(--g2)">' + A.money(m.today_in) + '</b></span>' +
          '<span>خرج اليوم <b style="color:var(--red)">' + A.money(m.today_out) + '</b></span>' +
          '</div>' +
          '<div style="display:flex;gap:14px;margin-top:4px;font-size:11.5px;color:var(--ink2)">' +
          '<span>' + m.today_count + ' فاتورة محصّلة</span>' +
          '<span>منها تحميل رصيد ' + A.money(m.today_loads || 0) + '</span>' +
          '</div>' +
          (lc ? '<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line2);font-size:11.5px">آخر تقفيل: ' + A.esc(fmtDT(lc.at)) +
            ' · فرق <b style="color:' + diffCls + '">' + A.money(lc.diff) + '</b></div>' : '') +
          '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">' +
          '<button class="btn" data-load="' + m.id + '" style="font-size:12px;padding:6px 10px">تحميل رصيد</button>' +
          '<button class="btn" data-close="' + m.id + '" style="font-size:12px;padding:6px 10px">تقفيل الخدمة</button>' +
          '<button class="btn ghost" data-stmt="' + m.id + '" style="font-size:12px;padding:6px 10px">كشف الحساب</button>' +
          '</div></div></div>';
      }).join('');
      host.querySelectorAll('[data-load]').forEach(b => b.onclick = () => loadDialog(list.find(x => String(x.id) === b.dataset.load)));
      host.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeDialog(list.find(x => String(x.id) === b.dataset.close)));
      host.querySelectorAll('[data-stmt]').forEach(b => b.onclick = () => stmtDialog(list.find(x => String(x.id) === b.dataset.stmt)));
      const note = el.querySelector('#sv-acc-note');
      if (note) note.textContent = 'كل خدمة ليها خزنة لوحدها · ' + new Date().toLocaleDateString('ar-EG');
    }

    function loadDialog(m) {
      if (!m) return;
      const accs = A.S.cashAccounts || [];
      A.modal({
        title: 'تحميل رصيد — ' + m.name, size: 'narrow',
        body: '<div class="tot"><span>الرصيد الحالي</span><b>' + A.money(m.balance) + '</b></div>' +
          '<div class="fld" style="margin-top:10px"><label>المبلغ المطلوب تحميله</label>' +
          '<input type="text" inputmode="decimal" id="ml-amt" value="" placeholder="0.00" style="font-size:22px;text-align:center;padding:12px"></div>' +
          '<div class="fld" style="margin-top:10px"><label>التحميل من</label><select id="ml-src">' +
          '<option value="drawer">درج الوردية المفتوحة</option>' +
          '<option value="treasury">خزينة</option></select></div>' +
          '<div class="fld" id="ml-acc-wrap" style="margin-top:10px;display:none"><label>الخزينة</label><select id="ml-acc">' +
          accs.map(a => '<option value="' + a.id + '">' + A.esc(a.name) + ' — رصيد ' + A.money(a.balance) + '</option>').join('') +
          '</select></div>' +
          '<div class="fld" style="margin-top:10px"><label>ملاحظة (اختياري)</label><input type="text" id="ml-note" placeholder="تحميل رصيد الصبح"></div>' +
          '<div class="hint" style="margin-top:8px">المبلغ بيتحوّل من الدرج أو الخزينة لحساب الخدمة — مش بيزيد مبيعات ولا أرباح.</div>',
        footer: '<button class="btn pri" data-ok>تحميل</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el2, close) => {
          const src = el2.querySelector('#ml-src');
          src.onchange = () => { el2.querySelector('#ml-acc-wrap').style.display = src.value === 'treasury' ? '' : 'none'; };
          el2.querySelector('[data-no]').onclick = close;
          el2.querySelector('#ml-amt').focus();
          el2.querySelector('[data-ok]').onclick = async () => {
            const amt = A.parseNum(el2.querySelector('#ml-amt').value);
            if (!(amt > 0)) { A.toast('اكتب المبلغ', 'bad'); return; }
            try {
              await A.api('machine_load', {
                machine_id: m.id, amount: amt, source: src.value,
                account_id: Number(el2.querySelector('#ml-acc').value) || 0,
                note: el2.querySelector('#ml-note').value.trim()
              });
              close(); A.toast('تم تحميل الرصيد', 'ok'); paintAccounts();
            } catch (e) { A.toast(e.message, 'bad'); }
          };
        }
      });
    }

    async function closeDialog(m) {
      if (!m) return;
      let d;
      try { d = await A.api('machine_close_preview', { machine_id: m.id }); }
      catch (e) { A.toast(e.message, 'bad'); return; }
      A.modal({
        title: 'تقفيل ' + m.name, size: 'narrow',
        body: '<div class="hint" style="margin-bottom:8px">تقفيل الخدمة منفصل تماماً عن تقفيل درج الكاشير.</div>' +
          '<div class="tot"><span>رصيد افتتاحي (من آخر تقفيل)</span><b>' + A.money(d.opening) + '</b></div>' +
          '<div class="tot"><span>دخل الفترة</span><b style="color:var(--g2)">' + A.money(d.in) + '</b></div>' +
          '<div class="tot"><span>خرج الفترة</span><b style="color:var(--red)">' + A.money(d.out) + '</b></div>' +
          '<div class="tot big"><span>المتوقع في الخزنة</span><b>' + A.money(d.expected) + '</b></div>' +
          '<div class="fld" style="margin-top:12px"><label>المبلغ المعدود فعلياً</label>' +
          '<input type="text" inputmode="decimal" id="mc-cnt" value="' + Number(d.expected).toFixed(2) + '" style="font-size:20px;text-align:center"></div>' +
          '<div class="fld" style="margin-top:10px"><label>ملاحظة التقفيل</label>' +
          '<input type="text" id="mc-note" placeholder="سبب الفرق لو فيه"></div>' +
          '<div class="hint" id="mc-diff" style="margin-top:8px"></div>',
        footer: '<button class="btn pri" data-ok>حفظ التقفيل</button><button class="btn" data-no>إلغاء</button>',
        onMount: (el2, close) => {
          const cnt = el2.querySelector('#mc-cnt');
          const upd = () => {
            const v = A.parseNum(cnt.value);
            const df = Math.round((v - Number(d.expected)) * 100) / 100;
            const box = el2.querySelector('#mc-diff');
            box.innerHTML = Math.abs(df) < 0.01
              ? '<b style="color:var(--g2)">مطابق للمتوقع</b>'
              : '<b style="color:var(--red)">فرق ' + A.money(df) + (df > 0 ? ' زيادة' : ' عجز') + '</b>';
          };
          cnt.oninput = upd; upd();
          el2.querySelector('[data-no]').onclick = close;
          el2.querySelector('[data-ok]').onclick = async () => {
            try {
              const r = await A.api('machine_close', {
                machine_id: m.id, counted: A.parseNum(cnt.value), note: el2.querySelector('#mc-note').value.trim()
              });
              close();
              A.modal({
                title: 'تم تقفيل ' + m.name, size: 'narrow',
                body: '<div class="tot"><span>المتوقع</span><b>' + A.money(r.expected) + '</b></div>' +
                  '<div class="tot"><span>المعدود</span><b>' + A.money(r.counted) + '</b></div>' +
                  '<div class="tot big"><span>الفرق</span><b style="color:' + (Math.abs(r.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(r.diff) + '</b></div>' +
                  '<div class="tot"><span>الرصيد بعد التقفيل</span><b>' + A.money(r.balance) + '</b></div>',
                footer: '<button class="btn pri" data-ok>تم</button>',
                onMount: (e3, c3) => { e3.querySelector('[data-ok]').onclick = c3; }
              });
              paintAccounts();
            } catch (e) { A.toast(e.message, 'bad'); }
          };
        }
      });
    }

    async function stmtDialog(m) {
      if (!m) return;
      let d;
      try { d = await A.api('machine_statement', { machine_id: m.id }); }
      catch (e) { A.toast(e.message, 'bad'); return; }
      const kindTxt = k => k === 'load' ? 'تحميل رصيد' : (k === 'collect' ? 'تحصيل فاتورة' : (k === 'out' ? 'توريد' : (k === 'adjust' ? 'تسوية' : k)));
      const fmtDT = v => { const t = String(v || ''); if (t.length < 16) return t; return t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4) + ' ' + t.slice(11, 16); };
      const rows = (d.moves || []).map(x =>
        '<tr><td>' + A.esc(fmtDT(x.ts)) + '</td><td>' + A.esc(kindTxt(x.kind)) +
        '<div style="font-size:10.5px;color:var(--ink3)">' + A.esc(x.note || '') + '</div></td>' +
        '<td class="n" style="color:' + (x.dir === 'in' ? 'var(--g2)' : 'var(--red)') + '">' + (x.dir === 'in' ? '+' : '−') + A.money(x.amount) + '</td></tr>').join('');
      const clos = (d.closings || []).map(c =>
        '<tr><td>' + A.esc(fmtDT(c.at)) + '</td><td>' + A.esc(c.user) + '</td>' +
        '<td class="n">' + A.money(c.expected) + '</td><td class="n">' + A.money(c.counted) + '</td>' +
        '<td class="n" style="color:' + (Math.abs(c.diff) < 0.01 ? 'var(--g2)' : 'var(--red)') + '">' + A.money(c.diff) + '</td></tr>').join('');
      A.modal({
        title: 'كشف حساب ' + m.name, size: 'wide',
        body: '<div class="tot"><span>الرصيد الحالي</span><b>' + A.money(d.machine.balance) + '</b></div>' +
          '<div class="tw" style="max-height:40vh;overflow:auto;margin-top:10px"><table class="tbl"><thead><tr><th>التاريخ</th><th>الحركة</th><th class="n">المبلغ</th></tr></thead><tbody>' +
          (rows || '<tr><td colspan="3" style="text-align:center;color:var(--ink3)">مفيش حركات في الفترة</td></tr>') + '</tbody></table></div>' +
          '<div class="tw" style="max-height:30vh;overflow:auto;margin-top:12px"><table class="tbl"><thead><tr><th>التقفيل</th><th>المستخدم</th><th class="n">متوقع</th><th class="n">معدود</th><th class="n">الفرق</th></tr></thead><tbody>' +
          (clos || '<tr><td colspan="5" style="text-align:center;color:var(--ink3)">مفيش تقفيلات</td></tr>') + '</tbody></table></div>',
        footer: '<button class="btn pri" data-ok>إغلاق</button>',
        onMount: (e2, c2) => { e2.querySelector('[data-ok]').onclick = c2; }
      });
    }

    paintMachines();
    paintPayMethods();
    paintList();
    paintAccounts();
  }

  A.views.services = render;
})();
