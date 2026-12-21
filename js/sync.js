/* ==========================================================================
   طابور المزامنة الدائم: كل فاتورة أوفلاين بتتحفظ على الجهاز بحالتها،
   وبتترحّل لوحدها لما الشبكة ترجع، ومعاها سجل واضح لكل فاتورة.
   ========================================================================== */
(function () {
  'use strict';
  const DB = 'hyper_sync';
  const STORE = 'queue';
  const ALERT_MIN = 10;   // تنبيه للمدير لو فاتورة عدّت المدة دي وهي معلّقة

  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          d.createObjectStore(STORE, { keyPath: 'uuid' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }
  function tx(mode) {
    return db().then(d => d.transaction(STORE, mode).objectStore(STORE));
  }
  function put(rec) {
    return tx('readwrite').then(st => new Promise((res, rej) => {
      const r = st.put(rec); r.onsuccess = () => res(rec); r.onerror = () => rej(r.error);
    }));
  }
  function all() {
    return tx('readonly').then(st => new Promise((res, rej) => {
      const out = []; const r = st.openCursor();
      r.onsuccess = e => { const c = e.target.result; if (c) { out.push(c.value); c.continue(); } else { res(out); } };
      r.onerror = () => rej(r.error);
    }));
  }
  function del(uuid) {
    return tx('readwrite').then(st => new Promise((res, rej) => {
      const r = st.delete(uuid); r.onsuccess = () => res(true); r.onerror = () => rej(r.error);
    }));
  }

  const listeners = [];
  function notify() { listeners.forEach(fn => { try { fn(); } catch (e) { } }); }

  function backoff(tries) {
    const secs = Math.min(300, Math.pow(2, Math.max(0, tries - 1)) * 5);
    return Date.now() + secs * 1000;
  }

  const Sync = {
    ready: false,
    onChange(fn) { listeners.push(fn); },

    async init() {
      if (this._initing) { return this._initing; }
      this._initing = this._initOnce();
      return this._initing;
    },

    async _initOnce() {
      try {
        await db();
        // ترحيل الطابور القديم (localStorage) لو موجود
        try {
          const legacy = JSON.parse(localStorage.getItem('hyper_queue') || '[]');
          if (Array.isArray(legacy) && legacy.length) {
            for (const p of legacy) {
              if (!p || !p.uuid) continue;
              await put({ uuid: p.uuid, payload: p, status: 'pending', tries: 0, next_at: 0, error: '', created_at: Date.now() });
            }
            localStorage.removeItem('hyper_queue');
          }
        } catch (e) { }
        this.ready = true;
        notify();
        return true;
      } catch (e) {
        // متصفح قديم بدون IndexedDB: نرجع لطابور localStorage البسيط
        this.ready = false;
        return false;
      }
    },

    async add(payload) {
      const rec = {
        uuid: payload.uuid, payload: payload, status: 'pending', tries: 0,
        next_at: 0, error: '', created_at: Date.now()
      };
      if (this.ready) { await put(rec); }
      else {
        const q = JSON.parse(localStorage.getItem('hyper_queue') || '[]');
        q.push(payload); localStorage.setItem('hyper_queue', JSON.stringify(q));
      }
      notify();
      return rec;
    },

    async list() {
      if (!this.ready) { try { await this.init(); } catch (e) { } }
      if (this.ready) { return (await all()).sort((a, b) => a.created_at - b.created_at); }
      return JSON.parse(localStorage.getItem('hyper_queue') || '[]').map(p => ({
        uuid: p.uuid, payload: p, status: 'pending', tries: 0, next_at: 0, error: '', created_at: Date.now()
      }));
    },

    async pendingCount() {
      const rows = await this.list();
      return rows.filter(r => r.status === 'pending').length;
    },

    async alerting() {
      const rows = await this.list();
      const now = Date.now();
      return rows.filter(r => r.status === 'pending' && now - r.created_at > ALERT_MIN * 60000);
    },

    async flush(apiFn, opts) {
      const rows = await this.list();
      const now = Date.now();
      const out = { sent: 0, conflicts: 0, retry: 0 };
      for (const r of rows) {
        if (r.status !== 'pending') { continue; }
        if (r.next_at && r.next_at > now) { out.retry++; continue; }
        try {
          const res = await apiFn('sale', r.payload);
          r.status = 'done';
          r.invoice_no = (res && res.invoice) ? res.invoice.no : null;
          r.duplicate = !!(res && res.duplicate);
          r.done_at = Date.now();
          if (this.ready) { await put(r); } 
          out.sent++;
        } catch (e) {
          if (!e.status) {
            r.tries = (r.tries || 0) + 1;
            r.next_at = backoff(r.tries);
            r.error = 'مفيش اتصال';
            if (this.ready) { await put(r); }
            out.retry++;
          } else {
            r.status = 'conflict';
            r.error = e.message || 'مرفوضة من السيرفر';
            r.http = e.status;
            if (this.ready) { await put(r); }
            out.conflicts++;
          }
        }
        notify();
      }
      return out;
    },

    async retryNow(uuid) {
      const rows = await this.list();
      const r = rows.find(x => x.uuid === uuid);
      if (!r) return false;
      r.next_at = 0; r.status = 'pending';
      if (this.ready) { await put(r); }
      notify();
      return true;
    },

    async drop(uuid) {
      if (this.ready) { await del(uuid); }
      else {
        const q = JSON.parse(localStorage.getItem('hyper_queue') || '[]').filter(p => p.uuid !== uuid);
        localStorage.setItem('hyper_queue', JSON.stringify(q));
      }
      notify();
    },

    async clearDone(olderThanMs) {
      const rows = await this.list();
      const cut = Date.now() - (olderThanMs || 86400000);
      for (const r of rows) {
        if (r.status === 'done' && (r.done_at || 0) < cut) { await this.drop(r.uuid); }
      }
    }
  };

  window.HyperSync = Sync;
})();
