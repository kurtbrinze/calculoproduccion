/* Tarjeta de temporada y ventanas flotantes.

   - La tarjeta de temporada lee el programa de la app Temporadas del Centro (window.RZTemp,
     /tema/rz-temporadas.js): para el día a producir y los 3 siguientes, cuántos QQ de cada clave
     hay que hacer para el pedido especial. Un cheque por día decide si ese extra entra al cálculo
     (Calculo.calcularFila lo suma encima del sugerido normal). El cheque viaja con la temporada,
     así que la tablet ve lo mismo.
   - Se puede mover por la pantalla (arrastrando su barra) o fijar a la derecha, corriendo las
     tablas a la izquierda.
   - La calculadora también se vuelve flotante y se arrastra igual. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lee = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const pon = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const n = (x, d) => Number(x || 0).toLocaleString('es-GT', { minimumFractionDigits: 0, maximumFractionDigits: d == null ? 1 : d });

  /* ---------- arrastrar ---------- */
  function arrastrable(caja, asa, clave, alSoltar) {
    const pos = lee(clave, null);
    const aplicar = (x, y) => {
      const w = caja.offsetWidth || 320, h = caja.offsetHeight || 200;
      x = Math.max(4, Math.min(window.innerWidth - Math.min(w, 120), x));
      y = Math.max(4, Math.min(window.innerHeight - 40, y));
      caja.style.left = x + 'px'; caja.style.top = y + 'px'; caja.style.right = 'auto'; caja.style.bottom = 'auto';
      void h;
    };
    if (pos) requestAnimationFrame(() => aplicar(pos.x, pos.y));
    let ini = null;
    asa.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button,input,select,label') || caja.classList.contains('fija')) return;
      const r = caja.getBoundingClientRect();
      ini = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      asa.setPointerCapture(e.pointerId); e.preventDefault();
    });
    asa.addEventListener('pointermove', (e) => { if (ini) aplicar(e.clientX - ini.dx, e.clientY - ini.dy); });
    const fin = (e) => {
      if (!ini) return; ini = null;
      try { asa.releasePointerCapture(e.pointerId); } catch (_) {}
      const r = caja.getBoundingClientRect(); pon(clave, { x: r.left, y: r.top });
      if (alSoltar) alSoltar();
    };
    asa.addEventListener('pointerup', fin); asa.addEventListener('pointercancel', fin);
    window.addEventListener('resize', () => { const p = lee(clave, null); if (p) aplicar(p.x, p.y); });
    return { aplicar };
  }

  /* ---------- calculadora flotante ---------- */
  let calcA = null;
  function calcFlotante() {
    const m = $('#calc'); if (!m) return;
    m.classList.add('flota');
    const asa = m.querySelector('.fila'); if (asa) { asa.classList.add('asa'); asa.title = 'Arrastra para moverla'; }
    calcA = arrastrable(m, asa || m, 'panprod_calcPos', () => m.classList.remove('enCol'));
    const b = $('#btnCalc'); if (b) b.addEventListener('click', () => setTimeout(acomodarCalc, 0));
    try { new MutationObserver(() => { if (!acomodando) acomodarCalc(); }).observe(m, { attributes: true, attributeFilter: ['style'] }); } catch (_) {}
  }
  /* Con la tarjeta de temporada fijada a la derecha, la calculadora se abre en esa misma
     columna, debajo de la tarjeta. Si se arrastra, se queda donde la dejen. */
  let acomodando = false;
  function acomodarCalc() { acomodando = true; try { acomodar(); } finally { setTimeout(() => { acomodando = false; }, 0); } }
  function acomodar() {
    const m = $('#calc'); if (!m) return;
    /* Fijada a la derecha ocupa toda la columna: desde arriba hasta la barra del día. */
    const barra = ($('.bar') || { offsetHeight: 0 }).offsetHeight;
    const fijaV = document.body.classList.contains('temp-fija') && caja && !caja.hidden;
    if (caja) { caja.style.maxHeight = ''; caja.style.bottom = fijaV ? (barra + 10) + 'px' : ''; }
    if (m.style.display !== 'grid') return;
    if (fijaV) {
      m.classList.add('enCol');
      const hc = m.offsetHeight || 420;
      caja.style.bottom = 'auto';
      caja.style.maxHeight = Math.max(150, window.innerHeight - 10 - hc - 24 - barra) + 'px';
      const r = caja.getBoundingClientRect();
      m.style.left = 'auto'; m.style.right = '12px'; m.style.bottom = 'auto';
      m.style.top = (r.bottom + 10) + 'px';
    } else if (m.classList.contains('enCol')) {
      m.classList.remove('enCol'); m.style.top = ''; m.style.right = ''; m.style.left = ''; m.style.bottom = '';
      const p = lee('panprod_calcPos', null); if (p && calcA) calcA.aplicar(p.x, p.y);
    }
  }

  /* ---------- tarjeta de temporada ---------- */
  const EST = 'panprod_tempFlot';
  const est = () => Object.assign({ abierta: true, fija: false, ver: 'ambos' }, lee(EST, {}));
  const ponEst = (o) => pon(EST, Object.assign(est(), o));
  let caja = null, boton = null;

  /* Todas las temporadas vigentes y todas sus claves (con programa propio o calculadas), con lo que hay que
     producir (QQ) y lo que se carga cada día. Con más de una cadena, primero el total de todas. */
  function datosVentana(fecha) {
    const T = window.RZTemp; if (!T) return null;
    const dias = [0, 1, 2, 3].map((k) => T.sumar(fecha, k)), fin = dias[3];
    const pt = T.planta ? T.planta() : null;
    const temps = (T.todas ? T.todas() : T.lista()).filter((t) => {
      if (t.activa === false || !(t.claves || []).length) return false;
      const r = T.rango(t); return r && r.hasta >= fecha && T.sumar(r.desde, -21) <= fin;
    }).map((t) => {
      const claves = {};
      t.claves.forEach((c) => {
        const prod = T.prodDe(t, c), dem = T.demanda(t, c), u = T.uxq(t, c);
        const pr = T.esProgramada(t, c), uS = pr && pt ? T.uxq(pt, c) : u;
        claves[c] = { programada: pr, q: {} };
        dias.forEach((f) => { claves[c].q[f] = { qq: +prod[f] || 0, uni: Math.round((+prod[f] || 0) * u), carga: dem[f] || 0, sol: (dem[f] || 0) / (uS || 1) }; });
      });
      const incl = {}; dias.forEach((f) => { incl[f] = T.incluida(t, f); });
      return { id: t.id, nombre: t.cadena ? t.cadena + ' · ' + t.nombre : t.nombre, claves, incl };
    });
    let total = null;
    /* Las claves de programa propio se programan juntas en la planta (todas las cadenas): sus QQ van en
       el total, que se muestra siempre que haya planta, aunque sea una sola cadena. */
    const prsP = pt ? pt.programadas : [];
    if (temps.length > 1 || prsP.length) {
      const claves = {};
      temps.forEach((t) => Object.entries(t.claves).forEach(([c, x]) => {
        const k = claves[c] || (claves[c] = { programada: false, q: {} });
        k.programada = k.programada || x.programada;
        dias.forEach((f) => {
          const a = k.q[f] || (k.q[f] = { qq: 0, uni: 0, carga: 0, qqCalc: 0, sol: 0 });
          a.qq += x.q[f].qq; a.uni += x.q[f].uni; a.carga += x.q[f].carga; a.sol += x.q[f].sol; if (t.incl[f]) a.qqCalc += x.q[f].qq;
        });
      }));
      if (pt) prsP.forEach((c) => {
        const k = claves[c] || (claves[c] = { programada: true, q: {} }); k.programada = true;
        const prod = T.prodDe(pt, c), u = T.uxq(pt, c);
        dias.forEach((f) => { const a = k.q[f] || (k.q[f] = { qq: 0, uni: 0, carga: 0, qqCalc: 0, sol: 0 }); a.qq = +prod[f] || 0; a.uni = Math.round(a.qq * u); a.qqCalc = T.incluida(pt, f) ? a.qq : 0; });
      });
      total = { id: '__planta', nombre: temps.length > 1 ? 'Total ' + temps.length + ' cadenas' : 'Total (programa de planta)', claves, incl: pt ? Object.fromEntries(dias.map((f) => [f, T.incluida(pt, f)])) : {} };
    }
    return { dias, temporadas: temps, total };
  }

  function tablaTemp(t, D, dia, esTotal) {
    const cs = Object.keys(t.claves);
    /* Claves con programa propio: QQ programados en la planta y QQ que pide la temporada (su carga en QQ).
       En cada cadena sólo se sabe lo que pide; el programado es de la planta y va en el total. */
    const ver = est().ver || 'ambos';
    const vb = (x) => x ? n(x) : '<span class="dim">—</span>';
    const valor = (v, progCh, progTot) => {
      if (progCh) return v.sol ? `<b>${n(v.sol)}</b>` : '<b class="dim">—</b>';
      if (progTot) {
        if (ver === 'prog') return `<b>${vb(v.qq)}</b>`;
        if (ver === 'sol') return `<b>${vb(v.sol)}</b>`;
        return `<b>${vb(v.qq)}<span class="tf-sl"> / ${v.sol ? n(v.sol) : '—'}</span></b>`;
      }
      return v.qq ? `<b>${n(v.qq)}</b>` : '<b class="dim">—</b>';
    };
    const celda = (v, i, fuera, progCh, progTot) => `<td class="${i === 0 ? 'hoy' : ''}${fuera ? ' fuera' : ''}"${progCh ? ' title="QQ que pide esta temporada (su carga del día en QQ). Lo programado es de la planta: ver el total."' : progTot ? ' title="QQ programados en la planta / QQ que piden las temporadas (carga del día en QQ)"' : ''}>${valor(v, progCh, progTot)}${v.carga ? `<small>carga ${n(v.carga, 0)}</small>` : ''}${esTotal && v.qq && Math.abs(v.qqCalc - v.qq) > 1e-9 ? `<small>al cálculo ${n(v.qqCalc)}</small>` : ''}</td>`;
    const hayProg = cs.some((c) => t.claves[c].programada);
    const cab = hayProg ? (esTotal ? ({ ambos: 'QQ prog. / solic.', prog: 'QQ programados', sol: 'QQ solicitados' }[ver]) : 'QQ (solic.)') : 'QQ';
    return `<div class="tf-temp${esTotal ? ' tf-total' : ''}"><div class="tf-nom">${esc(t.nombre)}</div>
      <table class="tf-tb" data-sin-flechas><thead><tr><th>${cab}</th>${D.dias.map((f, i) => `<th class="${i === 0 ? 'hoy' : ''}">${i === 0 ? 'Producir' : ''}<br>${dia(f)}</th>`).join('')}</tr></thead><tbody>
      ${cs.map((c) => `<tr><td class="cl">${esc(c)}${t.claves[c].programada ? '' : '<span title="Sin programa propio: se calcula de la carga del día siguiente"> ·</span>'}</td>${D.dias.map((f, i) => celda(t.claves[c].q[f], i, esTotal ? (t.claves[c].programada && !(t.incl || {})[f]) : (!t.claves[c].programada && !t.incl[f]), !esTotal && t.claves[c].programada, esTotal && t.claves[c].programada)).join('')}</tr>`).join('')}
      ${esTotal && !Object.values(t.claves).some((x) => x.programada) ? '' : `<tr class="tf-chk"><td title="${esTotal ? 'Que lo del programa de planta sume al cálculo de producción' : 'Que este día sume al cálculo de producción'}">${esTotal ? 'Planta al cálculo' : 'Al cálculo'}</td>${D.dias.map((f, i) => `<td class="${i === 0 ? 'hoy' : ''}"><input type="checkbox" data-tid="${esTotal ? '__planta' : t.id}" data-f="${f}"${(t.incl || {})[f] ? ' checked' : ''} aria-label="Incluir ${esc(t.nombre)} del ${f} en el cálculo"></td>`).join('')}</tr>`}
      </tbody></table></div>`;
  }

  function pintar() {
    if (!caja) return;
    const T = window.RZTemp, U = window.ProdUI;
    const fecha = U ? U.fecha() : null;
    const D = fecha && T ? datosVentana(fecha) : null;
    const hay = !!(D && D.temporadas.length);
    const enProd = !U || U.tab() === 'prod';
    const e = est();
    boton.hidden = !hay || !enProd || e.abierta;
    const ver = hay && enProd && e.abierta;
    caja.hidden = !ver;
    if (!ver) setTimeout(acomodarCalc, 0);
    document.body.classList.toggle('temp-fija', ver && e.fija);
    caja.classList.toggle('fija', e.fija);
    if (e.fija) { caja.style.left = ''; caja.style.top = ''; caja.style.right = ''; caja.style.bottom = ''; }
    else { const p = lee('panprod_tempPos', null); if (p && !caja.style.left) { caja.style.left = p.x + 'px'; caja.style.top = p.y + 'px'; } }
    if (!ver) return;
    const dia = (f) => { const d = new Date(f + 'T12:00:00'); return T.DIAS[d.getDay()].slice(0, 3) + ' ' + String(d.getDate()).padStart(2, '0'); };
    const cuerpo = caja.querySelector('.tf-cuerpo'), y = cuerpo.parentElement.scrollTop;
    const vSel = e.ver || 'ambos';
    cuerpo.innerHTML = (D.total && Object.values(D.total.claves).some((x) => x.programada) ? `<div class="tf-ver" role="group" aria-label="Qué ver en el programa propio">Programa propio: ${[['ambos', 'Prog. / Solic.'], ['prog', 'Programado'], ['sol', 'Solicitado']].map(([k, l]) => `<button type="button" class="btn ghost mini${vSel === k ? ' on' : ''}" data-ver="${k}">${l}</button>`).join('')}</div>` : '')
      + (D.total ? tablaTemp(D.total, D, dia, true) : '')
      + D.temporadas.map((t) => tablaTemp(t, D, dia, false)).join('')
      + '<div class="tf-nota">Programa propio: en el total, QQ programados en la planta / QQ que piden las temporadas ese día (la carga en QQ); en cada cadena, lo que pide. «·» = clave sin programa propio: QQ a producir (la carga del día siguiente). Debajo, lo que se carga. Con el cheque, los QQ del día se suman al sugerido. Programa en Centro de Control › Temporadas.</div>';
    cuerpo.parentElement.scrollTop = y;
    caja.querySelectorAll('[data-ver]').forEach((b) => { b.onclick = () => { ponEst({ ver: b.dataset.ver }); pintar(); }; });
    caja.querySelectorAll('[data-tid]').forEach((i) => { i.onchange = () => { T.setIncluir(i.dataset.tid, i.dataset.f, i.checked); if (U) U.repintar(); pintar(); }; });
    caja.querySelector('.tf-fijar').textContent = e.fija ? 'Soltar' : 'Fijar a la derecha';
    acomodarCalc();
  }

  function crear() {
    caja = document.createElement('div');
    caja.className = 'tflot'; caja.hidden = true;
    caja.innerHTML = `<div class="tf-barra asa" title="Arrastra para moverla"><b>Temporada</b><span class="tf-acc"><button type="button" class="btn ghost mini tf-fijar">Fijar a la derecha</button><button type="button" class="btn ghost mini tf-cerrar" aria-label="Cerrar">✕</button></span></div><div class="tf-cuerpo"></div>`;
    document.body.appendChild(caja);
    boton = document.createElement('button');
    boton.type = 'button'; boton.className = 'btn tfbtn'; boton.hidden = true; boton.title = 'Producción de temporada'; boton.textContent = '❄';
    document.body.appendChild(boton);
    const A = arrastrable(caja, caja.querySelector('.tf-barra'), 'panprod_tempPos');
    caja.querySelector('.tf-cerrar').onclick = () => { ponEst({ abierta: false }); pintar(); };
    caja.querySelector('.tf-fijar').onclick = () => {
      const fija = !est().fija; ponEst({ fija });
      if (fija) { caja.style.left = ''; caja.style.top = ''; caja.style.right = ''; }
      else { const p = lee('panprod_tempPos', null); if (p) A.aplicar(p.x, p.y); }
      pintar();
    };
    boton.onclick = () => { ponEst({ abierta: true }); pintar(); };
  }

  function iniciar() {
    calcFlotante();
    crear();
    window.addEventListener('prod-pinta', () => setTimeout(pintar, 0));
    window.addEventListener('resize', () => acomodarCalc());
    window.addEventListener('rz-temp-cambio', () => { if (window.ProdUI) window.ProdUI.repintar(); pintar(); });
    document.addEventListener('click', (e) => { if (e.target.closest('.tabs [role=tab]')) setTimeout(pintar, 0); });
    setTimeout(pintar, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.TempFlot = { pintar };
})();
