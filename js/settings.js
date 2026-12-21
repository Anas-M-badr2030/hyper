/* ==========================================================================
   الإعدادات: بيانات المتجر، الميزان، الصلاحيات، المستخدمون
   ========================================================================== */
(function () {
  const A = App, S = A.S;

  function render(el) {
    const st = S.settings || {};
    const mc = A.machineColors();
    el.innerHTML =
      '<div class="page-head"><h2>الإعدادات</h2><span class="sub">بيانات المتجر وإعدادات القراءة من الميزان</span></div>' +
      '<div class="grid g2" style="align-items:start">' +
      '<div class="card"><div class="card-h"><h3>بيانات المتجر</h3></div><div class="card-b">' +
      '<div class="fld" style="margin-bottom:10px"><label>اسم المتجر</label><input type="text" id="c-store" value="' + A.esc(st.store_name || '') + '"></div>' +
      '<div class="fld" style="margin-bottom:10px"><label>الفرع</label><input type="text" id="c-branch" value="' + A.esc(st.branch || '') + '"></div>' +
      '<div class="fld" style="margin-bottom:10px"><label>تليفون المتجر</label><input type="text" id="c-phone" value="' + A.esc(st.phone || '') + '"></div>' +
      '<div class="fld" style="margin-bottom:10px"><label>عبارة أسفل الإيصال</label><input type="text" id="c-footer" value="' + A.esc(st.receipt_footer || '') + '"></div>' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px">' +
      '<input type="checkbox" id="c-autoprint" ' + (String(st.auto_print == null ? '1' : st.auto_print) !== '0' ? 'checked' : '') + ' style="width:17px;height:17px"> طباعة تلقائية بعد البيع</label>' +
      '<div class="hint" style="margin-bottom:10px">لو مقفولة، الإيصال بيتفتح بعد البيع ومش بيطبع لوحده.</div>' +
      '<div class="fld"><label>اسم الجهاز</label><input type="text" id="c-device" value="' + A.esc(A.deviceName()) + '"></div>' +
      '<div class="hint">اسم الجهاز بيظهر على كل فاتورة، عشان تعرف كل كاشير بيكتب من أنهي جهاز.</div>' +
      '</div></div>' +
      '<div class="card"><div class="card-h"><h3>باركود الميزان</h3></div><div class="card-b">' +
      '<div class="hint" style="margin-bottom:10px">الميزان بيطبع باركود فيه كود الصنف والوزن. النظام بيقراه تلقائي في الكاشير من غير إدخال يدوي.</div>' +
      '<div class="grid g2">' +
      '<div class="fld"><label>بادئة الباركود</label><input type="text" id="c-prefix" value="' + A.esc(st.scale_prefix || '2') + '"></div>' +
      '<div class="fld"><label>عدد أرقام كود الصنف</label><input type="text" inputmode="numeric" id="c-clen" value="' + A.esc(st.scale_code_len || '5') + '"></div>' +
      '<div class="fld"><label>عدد أرقام الوزن</label><input type="text" inputmode="numeric" id="c-wlen" value="' + A.esc(st.scale_weight_len || '5') + '"></div>' +
      '<div class="fld"><label>عدد الخانات العشرية</label><input type="text" inputmode="numeric" id="c-dec" value="' + A.esc(st.scale_decimals || '3') + '"></div>' +
      '</div>' +
      '<div class="fld" style="margin-top:10px"><label>محتوى الباركود</label><select id="c-mode">' +
      '<option value="weight"' + (String(st.scale_mode || 'weight') === 'weight' ? ' selected' : '') + '>الوزن بالجرام</option>' +
      '<option value="price"' + (String(st.scale_mode) === 'price' ? ' selected' : '') + '>السعر بالقروش</option>' +
      '</select></div>' +
      '<div class="hint">مثال: بادئة 2 + كود 00015 + وزن 01250 = الباركود 200015012500 → جبنة ١.٢٥٠ كجم.</div>' +
      '</div></div>' +
      '<div class="card"><div class="card-h"><h3>الخدمات والمكنات</h3></div><div class="card-b">' +
      '<div class="hint" style="margin-bottom:10px">إضافة المكنات (فوري، مكسب، ضامن…)، وفئات كروت الشحن، وأنواع الفواتير — كلها من صفحة واحدة.</div>' +
      '<button class="btn" id="c-go-services">افتح صفحة الخدمات والمكنات</button>' +
      '</div></div>' +
      '<div class="card"><div class="card-h"><h3>الصلاحيات</h3></div><div class="card-b">' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px">' +
      '<input type="checkbox" id="c-disc" ' + (String(st.cashier_can_discount) === '1' ? 'checked' : '') + ' style="width:17px;height:17px"> السماح للكاشير بعمل خصم على الفاتورة</label>' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px">' +
      '<input type="checkbox" id="c-neg" ' + (String(st.allow_negative) === '1' ? 'checked' : '') + ' style="width:17px;height:17px"> السماح بالبيع برصيد سالب بدون تنبيه</label>' +
      '<div class="hint">تعديل أسعار الأصناف وحذفها وتسوية المخزون متاح للمدير وصاحب النشاط فقط.</div>' +
      '</div></div>' +
      (S.user && S.user.role === 'owner' ? '<div class="card"><div class="card-h"><h3>نسخة احتياطية</h3></div><div class="card-b">' +
        '<div class="hint" style="margin-bottom:10px">من هنا تنزّل نسخة كاملة من بيانات المحل في ملف واحد تحتفظ بيه عندك.</div>' +
        '<button class="btn" id="c-backup">تنزيل نسخة احتياطية الآن</button></div></div>' : '') +
      '<div class="card"><div class="card-h"><h3>تطبيق الطلبات</h3></div><div class="card-b">' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px">' +
      '<input type="checkbox" id="o-open" ' + (String(st.order_accept ?? '1') !== '0' ? 'checked' : '') + ' style="width:17px;height:17px"> استقبال طلبات أونلاين</label>' +
      '<div class="grid g2">' +
      '<div class="fld"><label>رسوم التوصيل (ج.م)</label><input type="text" inputmode="decimal" id="o-fee" value="' + A.esc(st.delivery_fee || '0') + '"></div>' +
      '<div class="fld"><label>الحد الأدنى للطلب (ج.م)</label><input type="text" inputmode="decimal" id="o-min" value="' + A.esc(st.min_order || '0') + '"></div>' +
      '<div class="fld"><label>مواعيد استقبال الطلبات</label><input type="text" id="o-hours" value="' + A.esc(st.order_hours || '') + '" placeholder="مثال: من ٩ ص إلى ١٢ بالليل"></div>' +
      '<div class="fld"><label>وقت التحضير التقديري</label><input type="text" id="o-prep" value="' + A.esc(st.prep_time || '') + '" placeholder="مثال: من ٣٠ إلى ٤٥ دقيقة"></div>' +
      '</div>' +
      '<div class="fld" style="margin-top:10px"><label>عنوان الفرع (بيظهر للعميل)</label><input type="text" id="o-addr" value="' + A.esc(st.store_address || '') + '" placeholder="مثال: ١٢ شارع الهرم، الجيزة"></div>' +
      '<div class="fld" style="margin-top:10px"><label>رقم واتساب للتواصل</label><input type="text" inputmode="tel" id="o-wa" value="' + A.esc(st.order_whatsapp || '') + '" placeholder="2010xxxxxxxx"></div>' +
      '<div class="fld" style="margin-top:10px"><label>جملة الترحيب أعلى التطبيق</label><input type="text" id="o-greet" value="' + A.esc(st.order_greeting || '') + '" placeholder="مثال: أهلاً بيك في هايبر ابن الوليد — طلبك عندنا في نص ساعة"></div>' +
      '<div class="fld" style="margin-top:10px"><label>كلمة قصيرة للعميل في صفحة التواصل</label><input type="text" id="o-support" value="' + A.esc(st.support_note || '') + '" placeholder="مثال: لأي استفسار أو تعديل في طلبك كلمنا على الواتساب"></div>' +
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-top:12px">' +
      '<input type="checkbox" id="o-offers" ' + (String(st.show_offers ?? '1') !== '0' ? 'checked' : '') + ' style="width:17px;height:17px"> إظهار قسم العروض في التطبيق</label>' +
      '<div class="hint">كل حاجة هنا تطبيق العملاء بيقراها من النظام مباشرة — الرسوم والحد الأدنى والمواعيد ووقت التحضير ورقم الواتساب.</div>' +
      '<div style="display:flex;align-items:center;gap:8px;margin-top:16px"><h3 style="font-size:13.5px">بنرات التطبيق</h3>' +
      '<div class="spacer" style="flex:1"></div><button class="btn" id="bn-add" type="button" style="font-size:12px;padding:6px 12px">+ بنر جديد</button></div>' +
      '<div id="bn-list" style="margin-top:8px"><div class="hint">جاري التحميل…</div></div>' +
      '</div></div>' +
      '<div class="card" style="grid-column:1/-1"><div class="card-h"><h3>المستخدمون والصلاحيات</h3>' +
      '<div class="spacer"></div>' +
      (S.user && S.user.role === 'owner' ? '<button class="btn pri" id="c-add-user" style="font-size:12.5px;padding:8px 14px">+ مستخدم جديد</button>' : '<span class="sub">الإضافة والتعديل لصاحب النشاط</span>') +
      '</div><div id="c-users"></div></div>' +
      '</div>' +
      '<div style="margin-top:14px;display:flex;gap:8px"><button class="btn pri" id="c-save">حفظ الإعدادات</button></div>';

    // ---------------------------------------------------------- البنرات
    async function loadBanners() {
      const host = el.querySelector('#bn-list');
      if (!host) return;
      let d;
      try { d = await A.api('banner_list', {}); } catch (e) { host.innerHTML = '<div class="hint">' + A.esc(e.message) + '</div>'; return; }
      const list = d.banners || [];
      if (!list.length) { host.innerHTML = '<div class="hint">مفيش بنرات — ضيف بنر بصورة وعنوان يظهر أعلى التطبيق.</div>'; return; }
      host.innerHTML = list.map(b =>
        '<div class="bn-row" data-b="' + b.id + '">' +
        '<span class="bn-thumb">' + (b.image ? '<img src="' + A.esc(b.image) + '">' : '') + '</span>' +
        '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + A.esc(b.title || 'بنر') + '</div>' +
        '<div class="hint" style="margin:2px 0 0">' + (b.from_date ? 'من ' + A.esc(b.from_date) : 'من غير تاريخ بداية') +
        (b.to_date ? ' · لحد ' + A.esc(b.to_date) : '') + (String(b.active) === '1' ? ' · شغال' : ' · متوقف') + '</div></div>' +
        '<button class="btn" data-bed="' + b.id + '" type="button" style="font-size:11.5px;padding:5px 10px">تعديل</button>' +
        '<button class="btn ghost" data-bdel="' + b.id + '" type="button" style="font-size:11.5px;padding:5px 10px">حذف</button>' +
        '</div>').join('');
      host.querySelectorAll('[data-bed]').forEach(btn => btn.onclick = () => bannerForm(list.find(x => x.id === Number(btn.dataset.bed))));
      host.querySelectorAll('[data-bdel]').forEach(btn => btn.onclick = () => {
        A.confirmBox('حذف بنر', 'البنر هيتشال من التطبيق. تحب تكمل؟', 'حذف', async () => {
          try { await A.api('banner_delete', { id: Number(btn.dataset.bdel) }); A.toast('اتحذف', 'ok'); loadBanners(); }
          catch (e) { A.toast(e.message, 'bad'); }
        });
      });
    }

    function bannerForm(b) {
      const isNew = !b;
      const cur = b || { title: '', image: '', link_type: 'none', link_id: null, from_date: '', to_date: '', active: 1 };
      const secs = (S.sections || []);
      const m = A.modal({
        title: isNew ? 'بنر جديد' : 'تعديل بنر',
        body:
          '<div class="fld"><label>عنوان البنر (اختياري)</label><input type="text" id="b-title" value="' + A.esc(cur.title || '') + '"></div>' +
          '<div class="fld" style="margin-top:10px"><label>صورة البنر <span class="req">*</span></label>' +
          '<div style="display:flex;gap:8px;align-items:center">' +
          '<span id="b-img-box" style="width:96px;height:52px;border-radius:10px;overflow:hidden;background:var(--soft-bg);border:1px solid var(--line);display:grid;place-items:center;font-size:10px;color:var(--ink3)">' +
          (cur.image ? '<img src="' + A.esc(cur.image) + '" style="width:100%;height:100%;object-fit:cover">' : 'مفيش') + '</span>' +
          '<input type="file" id="b-img" accept="image/*" style="display:none">' +
          '<button class="btn" id="b-pick" type="button">اختار صورة</button></div></div>' +
          '<div class="grid g2" style="margin-top:10px">' +
          '<div class="fld"><label>يفتح قسم</label><select id="b-sec"><option value="">بدون ربط</option>' +
          secs.map(sc => '<option value="' + sc.id + '"' + (Number(cur.link_id) === sc.id ? ' selected' : '') + '>' + A.esc(sc.name) + '</option>').join('') +
          '</select></div>' +
          '<div class="fld"><label>ترتيب</label><input type="text" inputmode="numeric" id="b-sort" value="' + A.esc(cur.sort || 0) + '"></div>' +
          '<div class="fld"><label>من تاريخ</label><input type="date" id="b-from" value="' + A.esc(cur.from_date || '') + '"></div>' +
          '<div class="fld"><label>لحد تاريخ</label><input type="date" id="b-to" value="' + A.esc(cur.to_date || '') + '"></div>' +
          '</div>' +
          '<label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px"><input type="checkbox" id="b-active" ' + (String(cur.active) === '1' ? 'checked' : '') + ' style="width:17px;height:17px"> البنر شغال</label>',
        footer: '<button class="btn pri" id="b-save2">حفظ</button><button class="btn" id="b-cancel">إلغاء</button>'
      });
      let img = cur.image || '';
      const box = m.querySelector('#b-img-box');
      const inp = m.querySelector('#b-img');
      m.querySelector('#b-pick').onclick = () => inp.click();
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        box.innerHTML = '…';
        try { img = await A.uploadImage(f, 1200); box.innerHTML = '<img src="' + A.esc(img) + '" style="width:100%;height:100%;object-fit:cover">'; }
        catch (e) { A.toast(e.message, 'bad'); box.innerHTML = 'مفيش'; }
      };
      m.querySelector('#b-cancel').onclick = () => m.close();
      m.querySelector('#b-save2').onclick = async () => {
        if (!img) { A.toast('ارفع صورة البنر', 'bad'); return; }
        const secId = m.querySelector('#b-sec').value;
        try {
          await A.api('banner_save', {
            id: isNew ? 0 : cur.id, title: m.querySelector('#b-title').value.trim(), image: img,
            link_type: secId ? 'section' : 'none', link_id: secId ? Number(secId) : null,
            from_date: m.querySelector('#b-from').value, to_date: m.querySelector('#b-to').value,
            active: m.querySelector('#b-active').checked, sort: Number(m.querySelector('#b-sort').value) || 0
          });
          A.toast('اتحفظ البنر', 'ok'); m.close(); loadBanners();
        } catch (e) { A.toast(e.message, 'bad'); }
      };
    }
    el.querySelector('#bn-add').onclick = () => bannerForm(null);
    loadBanners();

    el.querySelector('#c-save').onclick = async () => {
      const device = el.querySelector('#c-device').value.trim() || 'كاشير ١';
      localStorage.setItem('hyper_device', device);
      S.device = device;
      try {
        await A.api('settings_save', {
          settings: {
            store_name: el.querySelector('#c-store').value.trim(),
            branch: el.querySelector('#c-branch').value.trim(),
            phone: el.querySelector('#c-phone').value.trim(),
            receipt_footer: el.querySelector('#c-footer').value.trim(),
            auto_print: el.querySelector('#c-autoprint').checked ? '1' : '0',
            scale_prefix: el.querySelector('#c-prefix').value.trim(),
            scale_code_len: el.querySelector('#c-clen').value.trim(),
            scale_weight_len: el.querySelector('#c-wlen').value.trim(),
            scale_decimals: el.querySelector('#c-dec').value.trim(),
            scale_mode: el.querySelector('#c-mode').value,
            cashier_can_discount: el.querySelector('#c-disc').checked ? '1' : '0',
            allow_negative: el.querySelector('#c-neg').checked ? '1' : '0',
            order_accept: el.querySelector('#o-open').checked ? '1' : '0',
            delivery_fee: el.querySelector('#o-fee').value.trim() || '0',
            min_order: el.querySelector('#o-min').value.trim() || '0',
            order_hours: el.querySelector('#o-hours').value.trim(),
            prep_time: el.querySelector('#o-prep').value.trim(),
            order_whatsapp: el.querySelector('#o-wa').value.trim(),
            store_address: el.querySelector('#o-addr').value.trim(),
            order_greeting: el.querySelector('#o-greet').value.trim(),
            support_note: el.querySelector('#o-support').value.trim(),
            show_offers: el.querySelector('#o-offers').checked ? '1' : '0'
          }
        });
        A.toast('تم حفظ الإعدادات', 'ok');
        const b = await A.api('bootstrap', {});
        S.settings = b.settings;
        S.store = b.store;
        document.getElementById('store-name').textContent = S.store.name;
        document.getElementById('store-branch').textContent = S.store.branch;
        document.getElementById('device-name').textContent = device;
      } catch (e) { A.toast(e.message, 'bad'); }
    };

    el.querySelector('#c-go-services').onclick = () => A.go('services');

    const bkBtn = el.querySelector('#c-backup');
    if (bkBtn) bkBtn.onclick = async () => {
      try {
        const r = await A.api('backup_export', {});
        const blob = new Blob([JSON.stringify(r.dump, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'hyper-backup-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        A.toast('تم تنزيل النسخة الاحتياطية', 'ok');
      } catch (e) { A.toast(e.message, 'bad'); }
    };

    const addBtn = el.querySelector('#c-add-user');
    if (addBtn) addBtn.onclick = () => userForm(null);
    loadUsers();
  }

  const PERM_AR = {
    sell: 'بيع', return: 'مرتجع', discount: 'خصم', items: 'تعديل أصناف',
    stock: 'مخزون وتصنيع', purchases: 'مشتريات وموردين', reports: 'تقارير', loyalty: 'عملاء الولاء',
    loyalty_offers: 'إدارة عروض الولاء', loyalty_redeem: 'استبدال النقاط',
    damage_discount: 'خصم التالف (يخصم القطعة التالفة من غير مراجعة المدير)'
  };
  const ROLES = [['owner', 'مالك'], ['manager', 'مدير فرع'], ['cashier', 'كاشير'], ['stock', 'موظف مخزن']];

  async function loadUsers() {
    const host = document.getElementById('c-users');
    if (!host) return;
    let d;
    try { d = await A.api('users_list', {}); }
    catch (e) { host.innerHTML = '<div class="empty">' + A.esc(e.message) + '</div>'; return; }
    const owner = S.user && S.user.role === 'owner';
    host.innerHTML = d.users.map(u =>
      '<div style="display:flex;gap:10px;align-items:center;padding:11px 14px;border-bottom:1px solid var(--line2);flex-wrap:wrap">' +
      '<span style="width:32px;height:32px;border-radius:99px;background:var(--gs);color:var(--g2);display:grid;place-items:center;font-weight:600;font-size:13px">' + A.esc((u.name || '?').charAt(0)) + '</span>' +
      '<div style="flex:1;min-width:160px"><div style="font-size:13.5px;font-weight:500">' + A.esc(u.name) +
      (u.active ? '' : ' <span class="badge bad">موقوف</span>') + '</div>' +
      '<div style="font-size:11.5px;color:var(--ink3)">' + A.esc(A.ROLE_AR[u.role] || u.role) +
      ' · ' + A.esc(u.username) + (u.branch ? ' · ' + A.esc(u.branch) : '') +
      (u.discount_limit ? ' · حد خصم ' + u.discount_limit + '٪' : '') + '</div></div>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap;max-width:340px">' +
      (u.perms || []).map(p => '<span class="badge" style="font-size:10.5px">' + A.esc(PERM_AR[p] || p) + '</span>').join('') +
      '</div>' +
      (owner ? '<div style="display:flex;gap:6px">' +
        '<button class="btn ghost" data-edit="' + u.id + '" style="font-size:11.5px;padding:5px 10px">تعديل</button>' +
        (u.role === 'owner' ? '' : '<button class="btn ghost" data-toggle="' + u.id + '" style="font-size:11.5px;padding:5px 10px">' + (u.active ? 'إيقاف' : 'تفعيل') + '</button>') +
        '</div>' : '') +
      '</div>').join('');
    host.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      userForm(d.users.find(x => String(x.id) === b.dataset.edit));
    });
    host.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
      try {
        const r = await A.api('user_toggle', { id: Number(b.dataset.toggle) });
        A.toast(r.active ? 'تم تفعيل الحساب' : 'تم إيقاف الحساب', 'ok');
        loadUsers();
      } catch (e) { A.toast(e.message, 'bad'); }
    });
  }

  function userForm(u) {
    const isNew = !u;
    const cur = u || { name: '', username: '', role: 'cashier', branch: '', perms: ['sell', 'return'] };
    const permBoxes = Object.keys(PERM_AR).map(p =>
      '<label style="display:flex;align-items:center;gap:8px;font-size:13px;padding:6px 0">' +
      '<input type="checkbox" data-p="' + p + '" ' + ((cur.perms || []).includes(p) ? 'checked' : '') + ' style="width:17px;height:17px"> ' +
      PERM_AR[p] + '</label>').join('');
    A.modal({
      title: isNew ? 'مستخدم جديد' : 'تعديل مستخدم — ' + cur.name, size: 'wide',
      body: '<div class="grid g2">' +
        '<div class="fld"><label>الاسم</label><input type="text" id="u-name" value="' + A.esc(cur.name) + '"></div>' +
        '<div class="fld"><label>اسم الدخول (إنجليزي)</label><input type="text" id="u-user" value="' + A.esc(cur.username) + '" ' + (isNew ? '' : '') + '></div>' +
        '<div class="fld"><label>كود الدخول ' + (isNew ? '' : '(سيبه فاضي لو مش هتغيره)') + '</label><input type="text" inputmode="numeric" id="u-pin" value="" placeholder="٤ أرقام"></div>' +
        '<div class="fld"><label>الدور</label><select id="u-role">' +
        ROLES.map(r => '<option value="' + r[0] + '"' + (cur.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>').join('') +
        '</select></div>' +
        '<div class="fld"><label>الفرع</label><input type="text" id="u-branch" value="' + A.esc(cur.branch || '') + '" placeholder="الفرع الرئيسي"></div>' +
        '<div class="fld"><label>حد الخصم المسموح (٪ من الفاتورة)</label>' +
        '<input type="text" inputmode="decimal" id="u-dlimit" value="' + (cur.discount_limit ? cur.discount_limit : '') + '" placeholder="0 = من غير حد"></div>' +
        '</div>' +
        '<div class="card" style="margin-top:8px"><div class="card-h"><h3>الصلاحيات</h3><div class="spacer"></div>' +
        '<span class="sub">المالك عنده كل الصلاحيات دايماً</span></div><div class="card-b" style="display:grid;grid-template-columns:1fr 1fr">' +
        permBoxes + '</div></div>',
      footer: '<button class="btn pri" data-ok>حفظ</button><button class="btn" data-no>إلغاء</button>',
      onMount: (m, close) => {
        m.querySelector('[data-no]').onclick = close;
        m.querySelector('#u-name').focus();
        m.querySelector('[data-ok]').onclick = async () => {
          const perms = [...m.querySelectorAll('[data-p]')].filter(x => x.checked).map(x => x.dataset.p);
          try {
            await A.api('user_save', {
              id: isNew ? 0 : cur.id,
              name: m.querySelector('#u-name').value.trim(),
              username: m.querySelector('#u-user').value.trim(),
              pin: m.querySelector('#u-pin').value.trim(),
              role: m.querySelector('#u-role').value,
              branch: m.querySelector('#u-branch').value.trim(),
              discount_limit: A.parseNum(m.querySelector('#u-dlimit').value) || 0,
              perms: perms
            });
            close(); loadUsers(); A.toast('تم حفظ المستخدم', 'ok');
          } catch (e) { A.toast(e.message, 'bad'); }
        };
      }
    });
  }



  A.views.settings = render;
})();
