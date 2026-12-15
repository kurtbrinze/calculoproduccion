/* Datos grandes de Control Producción en IndexedDB, no en localStorage.
   El Centro de Control sirve todas sus apps desde el mismo sitio y todas comparten los ~10 MB de
   localStorage del navegador; los días guardados (≈2.3 MB), la base de sincronización (≈1.8 MB) y las
   copias de parámetros (≈0.6 MB) lo llenaban y ya no se podía «Guardar el día».
   Estas tres claves viven en memoria y se escriben en IndexedDB (sin ese límite). Al arrancar se leen
   antes que el resto de la app; la primera vez se pasan desde localStorage y se borran de ahí. */
(function () {
  'use strict';
  const GRANDES = ['panprod_dias', 'panprod_syncBase', 'panprod_copiasParams'];
  const BD = 'panprod_grande', ALM = 'kv';
  const mem = new Map(), sucio = new Map();
  let db = null, falla = null;

  function abrir() {
    return new Promise((ok, mal) => {
      const r = indexedDB.open(BD, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ALM);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
      r.onblocked = () => mal(new Error('base bloqueada'));
    });
  }
  const tx = (modo, fn) => new Promise((ok, mal) => {
    const t = db.transaction(ALM, modo), st = t.objectStore(ALM); let res;
    const q = fn(st); if (q) q.onsuccess = () => { res = q.result; };
    t.oncomplete = () => ok(res); t.onerror = () => mal(t.error); t.onabort = () => mal(t.error);
  });

  const listo = (async () => {
    try {
      db = await Promise.race([abrir(), new Promise((_, m) => setTimeout(() => m(new Error('IndexedDB no contestó')), 4000))]);
      for (const k of GRANDES) {
        let v = await tx('readonly', (st) => st.get(k));
        const ls = (() => { try { return localStorage.getItem(k); } catch (_) { return null; } })();
        if (ls != null) {
          /* Primera vez, o una pestaña con la versión anterior escribió después: lo de localStorage es lo
             más nuevo (esta versión nunca escribe estas claves ahí). */
          v = ls;
          await tx('readwrite', (st) => st.put(v, k));
        }
        if (ls != null) { try { localStorage.removeItem(k); } catch (_) {} }
        if (v != null) mem.set(k, v);
      }
    } catch (e) {
      falla = e; db = null;                               // sin IndexedDB: seguir con localStorage
      GRANDES.forEach((k) => { try { const v = localStorage.getItem(k); if (v != null) mem.set(k, v); } catch (_) {} });
      console.warn('[grande] IndexedDB no disponible, sigo con localStorage:', e);
    }
  })();

  let t = null;
  function escribir() {
    clearTimeout(t);
    t = setTimeout(async () => {
      const lote = [...sucio.entries()]; sucio.clear();
      if (!db) { lote.forEach(([k, v]) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {} }); return; }
      try { await tx('readwrite', (st) => { lote.forEach(([k, v]) => (v == null ? st.delete(k) : st.put(v, k))); }); }
      catch (e) { console.error('[grande] no se pudo escribir', e); lote.forEach(([k, v]) => { if (!sucio.has(k)) sucio.set(k, v); }); setTimeout(escribir, 3000); }
    }, 150);
  }
  // Escribir lo pendiente antes de cerrar la pestaña
  addEventListener('pagehide', () => { if (sucio.size && db) { const lote = [...sucio.entries()]; sucio.clear(); try { const st = db.transaction(ALM, 'readwrite').objectStore(ALM); lote.forEach(([k, v]) => (v == null ? st.delete(k) : st.put(v, k))); } catch (_) {} } });

  window.RZGrande = {
    es: (k) => GRANDES.includes(k),
    listo,
    get falla() { return falla; },
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { v = String(v); mem.set(k, v); sucio.set(k, v); escribir(); return true; },
    removeItem: (k) => { mem.delete(k); sucio.set(k, null); escribir(); },
  };
})();
