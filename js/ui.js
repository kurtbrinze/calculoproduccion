/* Interfaz: tablero de producción, inventario, historial, promedios y ajustes. */
(function () {
  'use strict';
  const D = window.Datos, C = window.Calculo, X = window.Excel;
  const VERSION = 'V.2026.114';
  const CZ5_UXQ = 1550;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const n0 = (v) => (v == null || !isFinite(v) ? '' : Math.round(v).toLocaleString('es-GT'));
  const n1 = (v) => (v == null || !isFinite(v) ? '' : Number(v).toLocaleString('es-GT', { maximumFractionDigits: 1 }));
  const n2 = (v) => (v == null || !isFinite(v) ? '' : Number(v).toLocaleString('es-GT', { maximumFractionDigits: 2 }));
  const TIPO_XLSX = { description: 'Libro de Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } };
  const TIPO_JSON = { description: 'Respaldo', accept: { 'application/json': ['.json'] } };

  /* Recordar el día en curso: la tablet se bloquea y al volver no hay que buscarlo. */
  const ultimaFecha = (() => {
    try { const f = localStorage.getItem('panprod_fecha'); return /^\d{4}-\d{2}-\d{2}$/.test(f || '') ? f : null; }
    catch (_) { return null; }
  })();
  const ui = { fecha: ultimaFecha || D.hoyISO(), abierta: null, tab: 'prod', sinCupo: null, sinTurnoHoy: null, famMatriz: '', vistaHist: 'turno', filtroPed: 'vivos', ventaClave: 'CZ5', pedResFecha: '', pedFecha: '', resAbierta: null, buscaPres: '' };
  const recordarFecha = () => { try { localStorage.setItem('panprod_fecha', ui.fecha); } catch (_) {} };

  // ---------- avisos ----------
  let tToast;
  function aviso(msg, tipo) {
    /* Un archivo que no entró en la carpeta se avisa en rojo y más tiempo. */
    if (/NO en la carpeta/.test(msg)) tipo = 'err';
    const el = $('#toast'); el.textContent = msg; el.className = 'show' + (tipo === 'err' ? ' err' : '');
    clearTimeout(tToast); tToast = setTimeout(() => { el.className = ''; }, tipo === 'err' ? 6500 : 3200);
  }
  const espera = (on, msg) => { $('#esperaMsg').textContent = msg || 'Procesando…'; $('#espera').className = on ? 'show' : ''; };

  /* La pantalla de espera se baja mientras hay una pregunta: si no, tapa los
     botones del cuadro y en la tablet no hay manera de contestar. */
  /**
   * Pregunta de dos botones: devuelve true o false.
   * Con `textoOtro` aparece un tercer botón en medio y devuelve 'otro'.
   * Cancelar —y tocar fuera del cuadro— siempre devuelve false, que siempre
   * quiere decir no hacer nada.
   */
  function preguntar(titulo, cuerpo, textoSi = 'Aceptar', textoOtro = null) {
    const ocupado = $('#espera').className === 'show';
    if (ocupado) $('#espera').className = '';
    return new Promise((res) => {
      $('#modalTit').textContent = titulo;
      $('#modalCuerpo').innerHTML = cuerpo;
      $('#modalSi').textContent = textoSi;
      $('#modalNo').textContent = 'Cancelar';
      const otro = $('#modalOtro');
      otro.hidden = !textoOtro;
      if (textoOtro) otro.textContent = textoOtro;
      const m = $('#modal'); m.classList.add('show');
      const cerrar = (v) => {
        m.classList.remove('show');
        $('#modalSi').onclick = null; $('#modalNo').onclick = null; otro.onclick = null;
        otro.hidden = true;
        if (ocupado) $('#espera').className = 'show';
        res(v);
      };
      $('#modalSi').onclick = () => cerrar(true);
      $('#modalNo').onclick = () => cerrar(false);
      otro.onclick = () => cerrar('otro');
      m.onclick = (e) => { if (e.target === m) cerrar(false); };
    });
  }

  /* Todo lo que el app entrega pasa por aquí: si hay una carpeta elegida va
     directo ahí, y si no, a la carpeta de Descargas del navegador. */
  const descargar = (blob, nombre, tipo) => window.Archivo.guardar(blob, nombre, { tipo });
  const donde = (r) => (r && r.modo === 'carpeta' ? ` en ${r.donde}`
    : (r && r.fallo ? ` en Descargas, NO en la carpeta: ${r.fallo}` : ''));

  // ---------- estado del día ----------
  const reg = () => D.registro(ui.fecha);

  /* ---------- Paros de producción: falla técnica que recortó lo programado de un turno ----------
     Sólo es un apunte del día (registro.paros). No entra a ningún cálculo: lo producido se escribe en
     Decidido, que es lo que usa el día siguiente. Lo programado se toma de lo decidido del turno al
     registrar el paro, y se puede corregir a mano. */
  const PARO_TIPOS = ['Mecánica', 'Eléctrica', 'Materia prima', 'Personal', 'Otra'];
  const parosDe = (r) => Object.values((r && r.paros) || {}).sort((a, b) => String(a.desde || '').localeCompare(String(b.desde || '')) || a.ts - b.ts);
  /* Paros que vienen de días anteriores y siguen ese día (rango de fechas). Se guardan en su primer día. */
  function parosQueSiguen(fecha) {
    const out = [], lim = D.sumarDias(fecha, -62);
    Object.keys(D.estado.dias || {}).forEach((f) => {
      if (f >= fecha || f < lim) return;
      Object.values((D.estado.dias[f] || {}).paros || {}).forEach((p) => { if (p.fechaFin && p.fechaFin >= fecha) out.push({ ...p, origen: f }); });
    });
    return out;
  }
  const rangoParo = (p, origen) => (p.fechaFin && p.fechaFin > origen ? `${D.fechaCorta(origen)} al ${D.fechaCorta(p.fechaFin)}` : '');
  function recorteParo(r, p, t) {
    const rend = {}; ((t && t.filas) || []).forEach((f) => { rend[f.clave] = f.rend; });
    const filas = Object.entries(p.programado || {}).filter(([, q]) => Number(q) > 0).map(([c, q]) => {
      const prod = Number(((r.turnos || {})[c] || {})[p.turno]) || 0, rec = Math.max(0, Number(q) - prod);
      return { clave: c, prog: Number(q), prod, rec, bolsas: rend[c] ? rec * rend[c] : null };
    });
    return { filas, prog: filas.reduce((a, f) => a + f.prog, 0), prod: filas.reduce((a, f) => a + f.prod, 0), rec: filas.reduce((a, f) => a + f.rec, 0) };
  }
  function parosPlantaHTML(r, planta, t) {
    const ps = parosDe(r).filter((p) => p.planta === planta), sig = parosQueSiguen(ui.fecha).filter((p) => p.planta === planta);
    if (!ps.length && !sig.length) return '';
    const rec = ps.reduce((a, p) => a + recorteParo(r, p, t).rec, 0);
    const todos = ps.concat(sig), n = todos.length;
    return `<span class="chip falta paro-pl" title="${esc(todos.map((p) => (D.TURNOS.find((x) => x.id === p.turno) || {}).nombre + ': ' + p.falla).join(' · '))}">⚠ ${n === 1 ? '1 paro' : n + ' paros'}${ps.length ? ` · recorte ${n2(rec)} QQ` : ' · sigue de días anteriores'}</span>`;
  }
  async function editarParo(turnoId, paroId, origen) {
    const fOrig = origen || ui.fecha, r = D.registro(fOrig), t = fOrig === ui.fecha ? (ui.calcParos || calc()) : null;
    const previo = paroId ? (r.paros || {})[paroId] : null;
    const tid = previo ? previo.turno : turnoId;
    const tu = D.TURNOS.find((x) => x.id === tid) || { nombre: tid };
    const planta = D.plantaDeTurno(tid), plNom = (D.PLANTAS.find((x) => x.id === planta) || {}).nombre || planta;
    /* Sólo las claves que hace este turno (más alguna que ya traiga programado). */
    const suyas = D.claves().filter((c) => (((D.estado.params.prod[c] || {}).turnos) || []).includes(tid));
    const claves = D.claves().filter((c) => (suyas.length ? suyas.includes(c) : D.puedeEnTurno(c, tid)) || Number(((r.turnos || {})[c] || {})[tid]) > 0 || (previo && Number((previo.programado || {})[c]) > 0));
    let prog = previo ? { ...previo.programado } : {};
    if (!previo) claves.forEach((c) => { const v = Number(((r.turnos || {})[c] || {})[tid]) || 0; if (v > 0) prog[c] = v; });
    let datos = { tipo: previo ? previo.tipo : 'Mecánica', desde: previo ? previo.desde || '' : '', hasta: previo ? previo.hasta || '' : '', falla: previo ? previo.falla : '', fechaFin: previo ? previo.fechaFin || fOrig : fOrig };
    for (;;) {
      const con = claves.filter((c) => Number(prog[c]) > 0), sin = claves.filter((c) => !(Number(prog[c]) > 0));
      const rc = previo ? recorteParo(r, { ...previo, programado: prog }, t) : null;
      const filaC = (c) => { const x = rc && rc.filas.find((f) => f.clave === c);
        return `<tr><td class="l clave">${esc(c)}</td><td class="num"><input type="number" min="0" step="0.25" data-paro-q="${esc(c)}" value="${prog[c] != null ? prog[c] : ''}" style="width:86px"></td>`
          + (previo ? `<td class="num">${x ? n2(x.prod) : ''}</td><td class="num${x && x.rec > 0 ? ' neg' : ''}">${x ? n2(x.rec) : ''}</td><td class="num">${x && x.bolsas != null ? n0(x.bolsas) : ''}</td>` : '') + '</tr>'; };
      const cab = `<tr><th class="l">Clave</th><th>Programado QQ</th>${previo ? '<th>Producido QQ</th><th>Recorte QQ</th><th>Recorte bolsas</th>' : ''}</tr>`;
      const cuerpo = `<div class="paro-form">
        <p class="dim" style="margin:0 0 10px">${esc(tu.nombre)} · ${esc(plNom)} · ${esc(D.fechaCorta(fOrig))}. ${previo ? 'Producido es lo decidido de este turno el ' + esc(D.fechaCorta(fOrig)) + ' (primer día del paro).' : 'Lo programado se toma de lo decidido de este turno; corrígelo si ya cambiaste lo decidido a lo producido.'}</p>
        <div class="fila" style="gap:10px;flex-wrap:wrap">
          <label class="campo">Tipo de falla<select id="paroTipo">${PARO_TIPOS.map((x) => `<option${x === datos.tipo ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
        </div>
        <div class="fila" style="gap:10px;flex-wrap:wrap;margin-top:8px;align-items:flex-end">
          <label class="campo">Desde<span class="paro-fh"><input type="date" value="${fOrig}" disabled title="El paro se registra en el día en que empezó"><input type="time" id="paroDesde" value="${esc(datos.desde)}"></span></label>
          <label class="campo">Hasta<span class="paro-fh"><input type="date" id="paroFechaFin" value="${esc(datos.fechaFin)}" min="${fOrig}"><input type="time" id="paroHasta" value="${esc(datos.hasta)}"></span></label>
          <span class="dim" style="font-size:.78rem;padding-bottom:8px">Si la falla siguió otros días, pon el último día: el paro se ve en cada día del rango.</span>
        </div>
        <label class="campo" style="margin-top:10px">Falla técnica<textarea id="paroFalla" rows="3" placeholder="Qué pasó, qué máquina, qué se hizo">${esc(datos.falla)}</textarea></label>
        <p id="paroErr" class="neg" style="margin:6px 0 0" hidden>Escribe la falla.</p>
        <div class="tabla-wrap" style="margin-top:12px"><table class="paro-t"><thead>${cab}</thead><tbody>${con.concat(sin).map(filaC).join('')}</tbody></table></div>
        ${rc ? `<p style="margin:10px 0 0"><b>Programado ${n2(rc.prog)} QQ · producido ${n2(rc.prod)} QQ · recorte ${n2(rc.rec)} QQ</b></p>` : ''}
      </div>`;
      const v = await preguntar(previo ? 'Paro de producción' : 'Registrar paro de producción', cuerpo, 'Guardar', previo ? 'Borrar paro' : null);
      const leer = () => {
        const ff = $('#paroFechaFin').value;
        datos = { tipo: $('#paroTipo').value, desde: $('#paroDesde').value, hasta: $('#paroHasta').value, falla: $('#paroFalla').value.trim(), fechaFin: ff && ff > fOrig ? ff : fOrig };
        const np = {}; document.querySelectorAll('#modalCuerpo [data-paro-q]').forEach((i) => { const q = Number(i.value); if (i.value !== '' && q > 0) np[i.dataset.paroQ] = q; }); prog = np;
      };
      if (v === 'otro') {
        if (await preguntar('Borrar paro', `<p>Se borra el apunte del paro de ${esc(tu.nombre)} del ${esc(D.fechaCorta(fOrig))}${datos.fechaFin > fOrig ? ' al ' + esc(D.fechaCorta(datos.fechaFin)) : ''}. Lo decidido no cambia.</p>`, 'Borrar')) {
          delete r.paros[paroId]; D.guardarDias(); pintarProduccion(); aviso('Paro borrado.');
        }
        return;
      }
      if (!v) return;
      leer();
      if (!datos.falla) { aviso('Escribe la falla técnica para guardar el paro.', 'warn'); continue; }
      if (!r.paros) r.paros = {};
      const id = paroId || ('p' + Date.now().toString(36));
      r.paros[id] = { id, turno: tid, planta, programado: prog, tipo: datos.tipo, desde: datos.desde, hasta: datos.hasta, fechaFin: datos.fechaFin, falla: datos.falla, ts: previo ? previo.ts : Date.now(), editado: Date.now() };
      D.guardarDias(); pintarProduccion();
      aviso(previo ? 'Paro actualizado.' : 'Paro registrado. Escribe en Decidido lo que de verdad se produjo.');
      return;
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-paro-nuevo],[data-paro-ver]'); if (!b) return;
    if (b.dataset.paroNuevo) editarParo(b.dataset.paroNuevo, null); else editarParo(null, b.dataset.paroVer, b.dataset.paroOrigen || null);
  });
  const calc = () => C.calcularTodo(D.estado, reg(), ui.fecha);

  // ================= PRODUCCIÓN =================
  /* Dos renglones de encabezado: el nombre arriba y de qué día habla abajo,
     igual que en Inventario. Sin eso no se sabe si lo que se ve es de hoy o
     del día anterior. */
  const th2 = (titulo, sub, cls) =>
    `<th${cls ? ` class="${cls}"` : ''}>${esc(titulo)}${sub ? `<span class="sub2">${esc(sub)}</span>` : ''}</th>`;

  /* Resumen del día para la tarjeta de Producción en el Centro de Control.
     Se deja en localStorage (el centro sirve esta app desde su mismo sitio y
     lo lee directo) y se avisa al centro por postMessage. Sólo lleva lo que
     la tarjeta muestra: QQ por planta y, en cada una, por turno con sus
     claves. Se reescribe sólo si cambió algo. */
  let resumenPrevio = '';
  /* Lo de un día para la tarjeta: QQ por planta y, en cada una, por turno con sus claves. */
  function diaResumen(t, fecha) {
    const plantas = D.PLANTAS.map((p) => {
      const v = t.plantas[p.id];
      const turnos = Object.values(t.turnos)
        .filter((x) => x.planta === p.id && (x.usado > 0 || x.activo))
        .map((x) => ({
          nombre: x.nombre, momento: x.momento, usado: x.usado, tope: x.tope, activo: x.activo,
          claves: t.filas.map((f) => ({ clave: f.clave, qq: Number(f.asign[x.id]) || 0 }))
            .filter((c) => c.qq > 0).sort((a, b) => b.qq - a.qq),
        }));
      return { id: p.id, nombre: p.nombre, trabaja: v.trabaja, sugerido: v.sugerido,
        decidido: v.decidido, tope: v.tope, turnos };
    });
    return { fecha,
      sugerido: t.filas.reduce((a, f) => a + f.sugeridoQQ, 0),
      decidido: t.filas.reduce((a, f) => a + f.decididoQQ, 0),
      faltantes: t.filas.filter((f) => f.alerta === 'FALTANTE').length, plantas };
  }
  /* La tarjeta del Centro navega por días: se manda de 3 días atrás a 4 adelante (y el día que se ve aquí).
     Se calcula sin crear registros nuevos y un momento después de pintar, para no frenar la pantalla. */
  let tSerie = null;
  function publicarResumen(t) {
    clearTimeout(tSerie);
    const fUi = ui.fecha, actual = diaResumen(t, fUi);
    tSerie = setTimeout(() => {
      try {
        const hoy = D.hoyISO(), fs = new Set([fUi]);
        for (let k = -3; k <= 4; k++) fs.add(D.sumarDias(hoy, k));
        const serie = [...fs].sort().map((f) => {
          if (f === fUi) return actual;
          const existia = !!D.estado.dias[f];
          try { return diaResumen(C.calcularTodo(D.estado, D.registro(f), f), f); }
          finally { if (!existia) delete D.estado.dias[f]; }
        });
        const datos = { ...actual, serie };
        const firma = JSON.stringify(datos);
        if (firma === resumenPrevio) return;
        resumenPrevio = firma;
        const msg = { v: 2, app: 'produccion', actualizado: new Date().toISOString(), datos };
        localStorage.setItem('cc.insight.produccion', JSON.stringify(msg));
        if (window.parent !== window) window.parent.postMessage({ tipo: 'cc:insight', id: 'produccion', insight: msg }, '*');
      } catch (_) { /* el resumen nunca debe romper la pantalla */ }
    }, 700);
  }

  /* Aviso de fechas especiales (Tendencias): el día de producción y los 3 siguientes. Con el cheque,
     la venta de esos días se ajusta con el factor de cada clave; sin él, queda el promedio normal. */
  function pintarFechasEsp() {
    const el = $('#evAviso'); if (!el) return;
    const E = window.RZEventos;
    if (!E) { el.innerHTML = ''; return; }
    const vistos = {}, items = [];
    [0, 1, 2, 3].forEach((k) => { const f = D.sumarDias(ui.fecha, k); E.enDia(f).forEach((x) => {
      const key = x.ev.id + '|' + x.ancla; const it = vistos[key] || (vistos[key] = items[items.push({ ev: x.ev, ancla: x.ancla, apagado: x.apagado, dias: [] }) - 1]);
      const g = (((E.datos().factores || {})[x.ev.id] || {})[x.off] || {})['*'];
      it.dias.push({ f, off: x.off, gen: g ? g[0] : null });
    }); });
    const exc = items.length && E.excluidas ? [...E.excluidas()] : [];
    el.innerHTML = items.map((it) => `<div class="aviso${it.apagado ? '' : ' warn'}" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
      <b>${esc(it.ev.nombre)}</b><span class="dim">${esc(D.fechaCorta(it.ancla))}</span>
      <span>${it.dias.map((d) => `${esc(D.fechaCorta(d.f))}: ${d.gen != null ? (d.gen >= 1 ? '+' : '') + Math.round((d.gen - 1) * 100) + ' % venta' : 'sin dato'}`).join(' · ')}</span>
      ${exc.length ? `<span class="dim" title="Se programan por cliente o cadena (Tendencias › Claves que no se ajustan)">sin ajuste: ${esc(exc.join(', '))}</span>` : ''}
      <label style="margin-left:auto;display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-evesp="${esc(it.ev.id)}" data-ancla="${esc(it.ancla)}"${it.apagado ? '' : ' checked'}>Ajustar la venta</label></div>`).join('');
    el.querySelectorAll('[data-evesp]').forEach((i) => { i.onchange = () => { E.setApagado(i.dataset.evesp, i.dataset.ancla, !i.checked); sinMoverse(pintarProduccion); }; });
  }

  /* Avisos que no empujan la pantalla: mientras se trabaja en la misma fecha, la caja de avisos no se
     encoge; si uno se resuelve al escribir, las tablas de abajo no suben. */
  function ponerAvisos(el, html) {
    const k = ui.fecha + '|' + ui.tab + '|' + (ui.visita || 0) + '|' + window.innerWidth;
    if (el.dataset.k !== k) { el.dataset.k = k; el.style.minHeight = ''; }
    el.innerHTML = html;
    const h = el.offsetHeight; if (h) el.style.minHeight = h + 'px';
  }
  function pintarProduccion() {
    try { window.dispatchEvent(new CustomEvent('prod-pinta', { detail: { fecha: ui.fecha } })); } catch (_) {}
    const t = calc();
    const r = reg();
    $('#inFecha').value = ui.fecha;
    { // Factor: el manual, o el automático de diciembre para la venta de mañana (lo que se produce hoy).
      const P = D.estado.params, fv = D.sumarDias(ui.fecha, 1), fa = P.factorDicAuto !== false ? C.factorDiciembre(fv) : null, inp = $('#inFactor');
      inp.value = fa != null ? fa.toFixed(2) : P.factorTemporada; inp.disabled = fa != null;
      inp.title = fa != null ? `Automático de diciembre: venta del ${D.fechaCorta(fv)} × ${fa.toFixed(2)}. Cada día usa su propio factor (1–7: 1.10 · 8–14: 1.15 · 15–21: 1.20 · 22–23: 0.80 · 24: 0.45 · 26–28: 0.80 · 29–30: 0.65 · 31: 0.25). Se apaga en Ajustes.` : 'Multiplica la venta promedio de todas las claves';
      const lb = document.querySelector('label[for="inFactor"]'); if (lb) lb.textContent = fa != null ? 'Factor dic. (auto)' : 'Factor temporada';
    }
    $('#lblDia').textContent = D.nombreDia(ui.fecha);
    $('#lblCubrir').innerHTML = rotuloCubre(t.filas, true);

    // --- indicadores ---
    const sug = t.filas.reduce((a, f) => a + f.sugeridoQQ, 0);
    const dec = t.filas.reduce((a, f) => a + f.decididoQQ, 0);
    const faltan = t.filas.filter((f) => f.alerta === 'FALTANTE').length;
    const tope = Object.values(t.turnos).filter((x) => x.activo && x.pct >= 0.999).length;
    pintarFechasEsp();
    $('#kpis').innerHTML =
      kpi('Sugerido total', n1(sug) + ' QQ') +
      kpi('Decidido', n1(dec) + ' QQ', dec > 0 ? 'bien' : '') +
      kpi('Claves con faltante', faltan, faltan ? 'alerta' : 'bien') +
      kpi('Turnos al tope', `${tope} de ${Object.values(t.turnos).filter((x) => x.activo).length}`);

    // --- el sugerido partido por planta ---
    const pl = t.plantas;
    const tarjetas = D.PLANTAS.map((x) => {
      const v = pl[x.id];
      const pct = v.tope > 0 ? Math.min(100, Math.round((v.decidido / v.tope) * 100)) : 0;
      return `<div class="planta ${v.trabaja ? '' : 'apagado'}">
        <b>${esc(v.nombre)}${v.trabaja ? '' : ' <span class="dim" style="font-weight:400;font-size:.8rem">no trabaja hoy</span>'}</b>
        <div class="qq"><strong>${n1(v.sugerido)}</strong><span>QQ sugeridos</span></div>
        <div class="barra"><i style="width:${pct}%"></i></div>
        <span class="dim" style="font-size:.82rem">${n2(v.decidido)} decididos de ${n2(v.tope)} QQ de capacidad</span>
        ${parosPlantaHTML(r, x.id, t)}
      </div>`;
    }).join('');
    const amb = pl.AMBAS;
    const extra = amb.sugerido > 0 ? `<div class="planta ambas">
        <b>Más de una planta</b>
        <div class="qq"><strong>${n1(amb.sugerido)}</strong><span>QQ sugeridos</span></div>
        <span class="dim" style="font-size:.82rem">${esc(amb.claves.join(', '))} — la planta la define el turno donde se reparta</span>
      </div>` : '';
    $('#plantas').innerHTML = tarjetas + extra;
    ui.calcParos = t;

    // --- turnos ---
    $('#turnos').innerHTML = Object.values(t.turnos).map((x) => {
      const pct = Math.min(100, Math.round(x.pct * 100));
      const cls = [!x.activo && 'apagado', x.excedido && 'excedido', !x.excedido && x.pct >= 0.999 && 'lleno', x.bajoMinimo && 'bajo'].filter(Boolean).join(' ');
      return `<div class="turno ${cls}">
        <b>${esc(x.nombre)}${x.rota ? ` <span class="chip mom">${esc(x.momento)}</span>` : ''}</b>
        <span class="papel">${esc(x.papel)}${x.trabaja ? '' : ' · no trabaja hoy'}</span>
        <div class="qq"><strong>${n2(x.usado)}</strong><span>de ${n2(x.tope)} QQ</span></div>
        <div class="barra"><i style="width:${pct}%"></i></div>
        ${x.excedido ? '<span class="chip falta" style="margin-top:7px">Pasa el tope</span>'
          : x.bajoMinimo ? `<span class="chip exceso" style="margin-top:7px">Mínimo ${n2(x.minimo)}</span>` : '<span class="chip" style="margin-top:7px;visibility:hidden">&nbsp;</span>'}
        <div class="paro-fila">${parosDe(r).filter((p) => p.turno === x.id).map((p) => `<button type="button" class="chip falta" data-paro-ver="${esc(p.id)}" title="${esc(p.falla)}">⚠ Paro${p.fechaFin && p.fechaFin > ui.fecha ? ' hasta ' + esc(D.fechaCorta(p.fechaFin)) : p.desde ? ' ' + esc(p.desde) + (p.hasta ? '–' + esc(p.hasta) : '') : ''}</button>`).join('')}${parosQueSiguen(ui.fecha).filter((p) => p.turno === x.id).map((p) => `<button type="button" class="chip falta" data-paro-ver="${esc(p.id)}" data-paro-origen="${p.origen}" title="${esc(p.falla)} · ${esc(rangoParo(p, p.origen))}">⚠ Paro sigue · desde ${esc(D.fechaCorta(p.origen))}</button>`).join('')}<button type="button" class="btn sec mini" data-paro-nuevo="${x.id}" title="Deja el apunte de lo programado y la falla que recortó la producción de este turno">⚠ Registrar paro</button></div>
      </div>`;
    }).join('');

    // --- avisos ---
    const av = [];
    const sinInv = t.filas.filter((f) => !f.stockAyer).length;
    if (sinInv === t.filas.length) av.push(['warn', 'Falta el stock de ayer',
      'Sin él el teórico PM sale de cero. Cárgalo en la pestaña Inventario con «Cargar STOCK AYER».']);
    else if (sinInv) av.push(['warn', `${sinInv} claves sin stock de ayer`,
      'Las que están vacías se calculan como si no hubiera existencia.']);
    const conPed = t.filas.filter((f) => f.pedidoBolsas > 0);
    if (conPed.length) {
      const b = conPed.reduce((a, f) => a + f.pedidoBolsas, 0);
      av.push(['', conPed.length === 1
        ? `Hoy entra una clave con pedido especial: ${n0(b)} bolsas`
        : `Hoy entran ${conPed.length} claves con pedido especial: ${n0(b)} bolsas`,
        conPed.map((f) => `${f.clave} ${n0(f.pedidoBolsas)} b`).join(' · ')
        + '. Ya están sumadas al sugerido; el detalle de cada clave dice para quién y para cuándo.']);
    }
    /* Lo que cambia al escribir (topes y pedidos sin cubrir) va en una franja que siempre está y siempre
       mide lo mismo: antes eran avisos que aparecían y desaparecían, y corrían las tablas. */
    const enRiesgo = t.filas.filter((f) => f.faltaPedido > 0);
    const paran = D.PLANTAS.filter((x) => t.plantas[x.id] && !t.plantas[x.id].trabaja);
    if (paran.length) av.push(['', `${paran.map((x) => x.nombre).join(' y ')} no trabaja${paran.length > 1 ? 'n' : ''} este día`,
      'Sus turnos quedan fuera del reparto. El calendario de cada planta se cambia en Parámetros.']);
    const desaj = t.filas.filter((f) => C.turnosUtiles(D.estado.params, f.clave).desajuste);
    if (desaj.length) av.push(['warn',
      desaj.length === 1 ? `${desaj[0].clave} está marcada para una planta donde ningún turno suyo trabaja`
                         : `${desaj.length} claves marcadas para una planta donde ningún turno suyo trabaja`,
      desaj.map((f) => `${f.clave} (${f.plantas.join(' y ')})`).join(' · ')
      + '. Se siguen repartiendo en sus turnos de siempre, así que el sugerido por planta no cuadra con lo decidido. '
      + 'Se arregla en Parámetros: o marcas la otra planta, o le das un turno de la planta marcada.']);
    const exc = Object.values(t.turnos).filter((x) => x.excedido);
    const linea = (mal, tit, det, ayuda) => `<div class="rev-l ${mal ? 'mal' : 'ok'}" title="${esc(mal ? tit + ': ' + det + ayuda : tit)}"><b>${esc(tit)}</b><span>${esc(det)}</span></div>`;
    const totPed = t.filas.filter((f) => f.pedidoBolsas > 0).length;
    $('#revProd').innerHTML = linea(exc.length, exc.length ? 'Turnos pasados de tope' : 'Turnos dentro del tope',
      exc.map((x) => `${x.nombre}: ${n2(x.usado)} de ${n2(x.tope)} QQ`).join(' · '), '')
      + linea(enRiesgo.length, enRiesgo.length ? (enRiesgo.length === 1 ? 'Un pedido sin cubrir' : `${enRiesgo.length} pedidos sin cubrir`) : (totPed ? 'Pedidos especiales cubiertos' : 'Sin pedidos especiales pendientes'),
        enRiesgo.map((f) => `${f.clave} faltan ${n0(f.faltaPedido)} b`).join(' · '), '. Sube un tope de turno, muévelo a otro turno, o escribe los quintales a mano.');
    if (ui.sinTurnoHoy && ui.sinTurnoHoy.length) {
      av.push(['', `${ui.sinTurnoHoy.length} claves no entraron al reparto`,
        ui.sinTurnoHoy.map((x) => `${x.clave} ${n2(x.qq)} qq`).join(' · ')
        + '. Sus turnos son de una planta que hoy descansa, o están puestos para no repartir '
        + 'en Parámetros; el sugerido se puede poner a mano o queda para la próxima corrida.']);
    }
    if (ui.sinCupo && ui.sinCupo.length) {
      av.push(['warn', `No cupo todo: faltan ${n2(ui.sinCupo.reduce((a, x) => a + x.qq, 0))} qq de turno`,
        ui.sinCupo.map((x) => `${x.clave} ${n2(x.qq)} qq`).join(' · ')
        + '. Se puede subir un tope en Parámetros, mover claves a otro turno, o dejarlo así y vigilar la cobertura.']);
    }
    publicarResumen(t);
    ponerAvisos($('#avisosProd'), av.map(([c, h, p]) => `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${esc(p)}</p></div>`).join(''));

    // --- una tabla por área de producción ---
    const dHoy = D.fechaCorta(ui.fecha);
    const dAyer = t.ctx.fStock ? D.fechaCorta(t.ctx.fStock) : 'sin conteo';
    const dMan = D.fechaCorta(D.sumarDias(ui.fecha, 1));
    const porClave = Object.fromEntries(t.filas.map((f) => [f.clave, f]));

    /* Lo que la foto de Zona 2 dejó en el día anterior, por persona. Sin esto
       la lectura se guarda y no se ve desde el día a producir, que es donde
       uno la busca. */
    function lineaAyerZ2(turnos) {
      const fA = D.sumarDias(ui.fecha, -1);
      const porT = D.porTurnoDe(fA);
      const hay = turnos.some((x) => Number(porT[x.id]) > 0);
      const total = turnos.reduce((a, x) => a + (Number(porT[x.id]) || 0), 0);
      const det = turnos.map((x) => `${esc(x.nombre)} <b>${porT[x.id] ? n2(porT[x.id]) : '—'}</b>`).join(' · ');
      return `<div class="ayerz2${hay ? '' : ' nada'}">
        <span>Producido el ${esc(D.fechaCorta(fA))}</span>
        ${hay ? `${det} · <b>${n2(C.redondea(total, 2))} QQ</b>`
          : 'Todavía no se ha leído la foto de ese día. Se lee con «Leer foto Z2» y queda guardada en el día de la hoja.'}
      </div>`;
    }

    const cuerpo = D.areasUsadas().map((area) => {
      const turnos = D.turnosDeArea(area.id);
      const filas = D.clavesDeArea(area.id).map((c) => porClave[c]).filter(Boolean);
      if (!filas.length) return '';
      const ids = turnos.map((x) => x.id);
      const th = `<tr>
        ${th2('Clave', '', 'l')}
        ${th2('Stock + prod', dAyer)}${th2('Teórico PM hoy', dHoy)}${th2('Sugerido QQ', 'hasta donde cabe', 'cSug')}
        ${turnos.map((x) => th2(x.nombre + (x.rota ? ` · ${D.momentoDeTurno(x.id, ui.fecha)}` : ''), dHoy)).join('')}
        ${th2('Decidido QQ', dHoy, 'cDec')}${th2('= Bolsas', dHoy)}
        ${th2('Teórico PM mañana', dMan)}${th2('Cobertura', '')}${th2('Alerta', '', 'l')}</tr>`;
      const tb = filas.map((f) => filaProd(f, turnos, ids, t.turnos)).join('');
      const sumArea = filas.reduce((a, f) => a + decididoEn(f, ids), 0);
      const bolsasArea = filas.reduce((a, f) => a + decididoEn(f, ids) * f.rend, 0);
      /* Fila de totales: el sugerido del área y lo que lleva cada turno. Es lo
         que se mira para saber si la jornada cabe antes de guardar. El sugerido
         suma el que cabe, no la necesidad cruda: la cruda ya está arriba. */
      const sugArea = filas.reduce((a, f) => a + sugeridoQueCabe(f, turnos, t.turnos), 0);
      const porTurno = turnos.map((x) =>
        C.redondea(filas.reduce((a, f) => a + (Number(f.asign[x.id]) || 0), 0), 2));
      /* La capacidad del área es la suma de los topes de sus turnos activos. */
      const topeArea = turnos.reduce((a, x) => a + ((t.turnos[x.id] || {}).tope || 0), 0);
      /* Todas las casillas del total llevan las mismas dos líneas —el número
         arriba y el tope abajo— aunque la de abajo vaya vacía. Si no, la
         columna que sí tiene tope empuja su número hacia arriba y la fila
         queda despareja. */
      const celTot = (valor, abajo) => `<td><b>${valor}</b>`
        + `<span class="mini">${abajo || '&nbsp;'}</span></td>`;
      const pie = `<tr class="totales">
        <td class="l">TOTAL</td><td></td><td></td>
        ${celTot(sugArea ? n2(C.redondea(sugArea, 2)) : '—')}
        ${porTurno.map((v, i) => {
          const cupo = t.turnos[turnos[i].id] || {};
          return celTot(v ? n2(v) : '—', cupo.tope ? `de ${n2(cupo.tope)}` : '');
        }).join('')}
        ${celTot(sumArea ? n2(C.redondea(sumArea, 2)) : '—', `de ${n2(C.redondea(topeArea, 2))}`)}
        ${celTot(bolsasArea ? n0(bolsasArea) : '—')}
        <td></td><td></td><td></td></tr>`;
      const cubre = rotuloCubre(filas);
      const planta = (D.PLANTAS.find((x) => x.id === area.planta) || {}).nombre || area.planta;
      const trabaja = t.plantas[area.planta] ? t.plantas[area.planta].trabaja : true;
      /* Zona 2 entrega su producción al día siguiente, en la foto. Ese dato se
         guarda en el día de la hoja —el anterior— y desde acá no se vería,
         así que se muestra: es la forma de comprobar que la lectura entró, y
         es lo que alimenta la columna QQ PM Z2 de la hoja de bolsa. */
      const ayer = area.id === 'Z2' ? lineaAyerZ2(turnos) : '';
      return `<div class="card ${trabaja ? '' : 'apagado'}" style="margin-bottom:14px;padding:0;overflow:hidden">
        <div style="display:flex;align-items:baseline;gap:12px;padding:12px 16px;flex-wrap:wrap">
          <h3 style="margin:0">${esc(area.nombre)}</h3>
          <span class="chip nada">${esc(planta)}</span>
          <span class="dim" style="font-size:.86rem">${filas.length} claves · ${n2(sumArea)} QQ · ${n0(bolsasArea)} bolsas</span>
          <span class="dim" style="font-size:.86rem;margin-left:auto">${trabaja ? 'Cubre: ' + cubre : 'Esta planta no trabaja hoy'}</span>
        </div>
        ${ayer}
        <div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0">
          <table data-anchos="prod-${esc(area.id)}"><thead>${th}</thead><tbody>${tb}</tbody><tfoot>${pie}</tfoot></table>
        </div></div>`;
    }).join('');
    $('#famCont').innerHTML = cuerpo;
    /* Los anchos estables los pone ahora el script común de tablas del Centro (rz-tablas.js) para todas las apps. */

    /* El botón de sincronizar de la barra se muestra según esté encendida.
       Antes se quedaba escondido hasta entrar a Parámetros y sólo se veía
       porque el `hidden` no estaba surtiendo efecto. */
    const bSync = $('#btnSync');
    if (bSync) bSync.hidden = !window.Sync.activo();

    ui.decQQ = dec;
    pintarDiaTrab();
  }

  /**
   * El día de trabajo, arriba y grande, en todas las pestañas. Lleva cuánto
   * falta o pasó respecto a hoy: lo normal es producir para hoy o mañana, y
   * cualquier otro día se pinta en amarillo para que salte a la vista.
   */
  function pintarDiaTrab() {
    const el = $('#diaTrab');
    if (!el || !ui.fecha) return;
    const f = ui.fecha;
    $('#diaTrabFecha').textContent = `${D.nombreDia(f).replace('MIERCOLES', 'MIÉRCOLES')
      .replace('SABADO', 'SÁBADO')} ${D.fechaLarga(f)}`;
    const dif = Math.round((D.desdeISO(f) - D.desdeISO(D.hoyISO())) / 86400000);
    const txt = dif === 0 ? 'HOY' : dif === 1 ? 'MAÑANA' : dif === -1 ? 'AYER'
      : dif > 1 ? `EN ${dif} DÍAS` : `HACE ${-dif} DÍAS`;
    const normal = dif === 0 || dif === 1;
    const rel = $('#diaTrabRel');
    rel.textContent = txt;
    rel.classList.toggle('lejos', !normal);
    el.classList.toggle('otro', !normal);
    const nd = Object.keys(D.estado.dias).filter((x) => D.estado.dias[x].cerrado).length;
    $('#diaTrabDet').textContent = (ui.decQQ !== undefined ? `${n1(ui.decQQ)} QQ decididos · ` : '')
      + (nd === 1 ? '1 día guardado' : `${nd} días guardados`);
    el.setAttribute('aria-label', `Trabajando el ${$('#diaTrabFecha').textContent}, ${txt.toLowerCase()}. Tocar para cambiar el día.`);
  }

  const kpi = (t, v, cls = '') => `<div class="kpi ${cls}"><span>${esc(t)}</span><strong>${esc(v)}</strong></div>`;

  /** Las plantas donde se produce algo de esa familia. */
  function plantasDeFamilia(famId) {
    const out = new Set();
    D.activos().forEach((p) => {
      if (famId && p.familia !== famId) return;
      C.plantasDe(D.estado.params, p.clave).forEach((x) => out.add(x));
    });
    return [...out];
  }

  /**
   * Qué días cubre el cálculo. Como cada planta tiene su calendario, las filas
   * no siempre coinciden: cuando difieren se nombra la planta de cada tramo.
   */
  function rotuloCubre(filas, conPrefijo) {
    if (!filas.length) return '';
    const grupos = new Map();
    filas.forEach((f) => {
      const k = f.offs.join(',');
      if (!grupos.has(k)) grupos.set(k, f.offs);
    });
    const dias = (offs) => offs.map((o) => D.fechaCorta(D.sumarDias(ui.fecha, o))).join(', ');
    if (grupos.size === 1) {
      const offs = [...grupos.values()][0];
      return (conPrefijo ? `Cubre ${offs.length} día${offs.length > 1 ? 's' : ''}: ` : '') + esc(dias(offs));
    }
    /* Varios tramos: se nombra la planta cuyo propio calendario da cada uno,
       que es lo que explica la diferencia. */
    const nombre = (id) => (D.PLANTAS.find((x) => x.id === id) || {}).nombre || id;
    return [...grupos.values()].map((offs) => {
      const k = offs.join(',');
      const suyas = D.PLANTAS
        .filter((x) => C.offsetsACubrir(D.estado.params, ui.fecha, null, [x.id]).join(',') === k)
        .map((x) => nombre(x.id));
      return `<b>${esc(suyas.length ? suyas.join(' y ') : offs.length + ' días')}</b> ${esc(dias(offs))}`;
    }).join(' · ');
  }

  /* Lo decidido dentro de un área: sólo los turnos de esa tarjeta. Una clave
     que se hace en las dos plantas sale en las dos, y cada una muestra lo
     suyo en vez de repetir el total. */
  function decididoEn(f, ids) {
    if (!ids) return f.decididoQQ;
    return C.redondea(ids.reduce((a, t) => a + (Number(f.asign[t]) || 0), 0), 2);
  }

  /**
   * Lo más que esa clave podría producirse en esa área: la suma de los topes
   * de sus turnos que trabajan ese día, y el máximo diario del producto si lo
   * tiene. Un turno sin tope escrito no se cuenta como cero —sería apagar la
   * clave por un parámetro en blanco— sino como sin límite.
   */
  function topeDeClave(clave, turnos, cupos) {
    const cfg = D.estado.params.prod[clave] || {};
    /* Sólo cuenta la capacidad de los turnos que de verdad van a recibir algo:
       un turno fuera del reparto no es capacidad disponible. */
    const suyos = turnos.filter((x) => D.puedeEnTurno(clave, x.id)
      && C.turnoTrabaja(D.estado.params, x.id, ui.fecha)
      && (D.estado.params.turnos[x.id] || {}).reparte !== false);
    let cap;
    if (!suyos.length) cap = 0;
    else if (suyos.some((x) => !(((cupos || {})[x.id] || {}).tope > 0))) cap = Infinity;
    else cap = suyos.reduce((a, x) => a + cupos[x.id].tope, 0);
    const md = Number(cfg.maxDia) > 0 ? Number(cfg.maxDia) : Infinity;
    return Math.min(cap, md);
  }

  /** El sugerido ya recortado a lo que de verdad cabe, al múltiplo de abajo. */
  function sugeridoQueCabe(f, turnos, cupos) {
    const tope = topeDeClave(f.clave, turnos, cupos);
    if (!isFinite(tope)) return f.sugeridoQQ;
    let v = Math.min(f.sugeridoQQ, tope);
    const m = Number((D.estado.params.prod[f.clave] || {}).mult) || 0;
    if (m > 0) v = Math.floor(v / m + 1e-9) * m;
    return C.redondea(Math.max(0, v), 2);
  }

  function filaProd(f, turnos, ids, cupos) {
    const cfg = D.estado.params.prod[f.clave];
    const sugCabe = sugeridoQueCabe(f, turnos, cupos);
    const cob = f.cobertura;
    const cobCls = cob == null ? '' : (cob < 1 ? 'baja' : (cob > f.cobMax ? 'alta' : ''));
    const chip = { OK: 'ok', FALTANTE: 'falta', EXCESO: 'exceso', 'TOPE VIDA UTIL': 'vida',
      'MENOS DE UN LOTE': 'vida', 'SIN VENTA': 'nada', 'PEDIDO EN RIESGO': 'falta' }[f.alerta] || 'nada';
    const chipPed = f.pedidoBolsas > 0 && f.alerta !== 'PEDIDO EN RIESGO'
      ? '<span class="chip ped" style="margin-left:5px">PEDIDO</span>' : '';
    const inputs = turnos.map((x) => {
      const puede = D.puedeEnTurno(f.clave, x.id);
      const v = f.asign[x.id];
      return `<td><input class="inqq ${puede ? '' : 'na'} ${v ? 'puesto' : ''}" inputmode="decimal"
        ${puede ? '' : 'disabled tabindex="-1"'} data-clave="${esc(f.clave)}" data-turno="${x.id}"
        value="${v ? n2(v) : ''}" aria-label="${esc(f.clave)} en ${esc(x.nombre)}"></td>`;
    }).join('');
    const abierta = ui.abierta === f.clave;
    const det = abierta ? `<tr class="detalle"><td colspan="${8 + turnos.length}">${explicacion(f)}</td></tr>` : '';
    const dec = decididoEn(f, ids);
    /* Si la clave se hace en más de una planta, la tarjeta muestra su parte;
       el total de la clave queda a la vista para no perderlo. */
    const otras = ids && f.decididoQQ - dec > 1e-9
      ? `<span class="mini">${n2(f.decididoQQ)} en total</span>` : '';
    return `<tr data-fila="${esc(f.clave)}">
      <td class="l clave"><button type="button" class="verDet" data-clave="${esc(f.clave)}"
          style="background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
          ${esc(f.clave)} <span style="color:var(--muted);font-weight:400">${abierta ? '▾' : '▸'}</span>
          <span class="mini">${n0(f.rend)} bolsas/QQ</span></button></td>
      <td class="num">${n0(f.disponible)}</td>
      <td class="num">${n0(f.teoricoHoy)}</td>
      <td class="num sug ${sugCabe ? '' : 'cero'}">${sugCabe ? n2(sugCabe) : '—'}
        ${sugCabe < f.sugeridoQQ - 1e-9
          ? `<span class="mini">de ${n2(f.sugeridoQQ)} que hacen falta</span>` : ''}
        ${f.tempQQ > 0 ? `<span class="mini" title="Programa de temporada (app Temporadas), se suma a la producción normal">incluye ${n2(f.tempQQ)} de temporada</span>` : ''}</td>
      ${inputs}
      <td class="num"><b>${dec ? n2(dec) : '—'}</b>${otras}</td>
      <td class="num bolsas">${dec ? n0(dec * f.rend) : '—'}</td>
      <td class="num ${f.teoricoManana < 0 ? 'neg' : ''}">${n0(f.teoricoManana)}</td>
      <td class="num cob ${cobCls}">${cob == null ? '—' : n1(cob) + ' d'}</td>
      <td class="l"><span class="chip ${chip}">${esc(f.alerta)}</span>${chipPed}</td>
    </tr>${det}`;
  }

  /** Explica en palabras de dónde sale el sugerido de esa clave. */
  function explicacion(f) {
    const p = C.politica(D.estado.params, f.clave);
    const dias = f.ventas.map((v, i) => `${D.fechaCorta(D.sumarDias(ui.fecha, f.offs[i]))}: ${n0(v)}`).join(' · ');
    const li = (t, v, cls = '') => `<li><span>${t}</span><span class="v ${cls}">${v}</span></li>`;
    const falta = f.teoricoManana < 0;
    /* S11 es de donde sale el tostado: junto a su cálculo se ve cuánto S11T
       quedó en bolsas. Lo escrito a mano en Secundarios manda sobre la lectura. */
    let s11t = null;
    if (f.clave === 'S11' && window.Secundarios) {
      const S = window.Secundarios;
      const a = S.alertaS11T(ui.fecha);
      const mano = String(S.valor(S.leer() || {}, 'esp', 'S11T', 'parr') ?? '').trim();
      const parr = mano !== '' && !Number.isNaN(S.num(mano)) ? S.num(mano) : a.parrillas;
      s11t = { fecha: a.fecha, mano: mano !== '' && parr != null && parr !== a.parrillas,
        parr, bolsas: parr == null ? null : Math.round(parr * S.POR_PARRILLA_S11T),
        poco: parr != null && parr <= S.TOPE_S11T };
    }
    const liS11T = !s11t ? '' : li(`Inventario S11T (PM ${esc(D.fechaCorta(s11t.fecha))})`,
      s11t.parr == null ? '<span class="dim">sin conteo</span>'
        : `${n2(s11t.parr)} parr × ${window.Secundarios.POR_PARRILLA_S11T} = <b>${n0(s11t.bolsas)} b</b>`,
      s11t.poco ? 'neg' : '');
    const pS11T = !s11t ? '' : `<p>${s11t.parr == null
      ? `No hay conteo de <b>S11T</b> de la tarde del ${esc(D.fechaCorta(s11t.fecha))}.`
      : `De S11T quedan <b>${n0(s11t.bolsas)} bolsas</b> (${n2(s11t.parr)} parrillas × ${window.Secundarios.POR_PARRILLA_S11T})
         según el conteo de la tarde del ${esc(D.fechaCorta(s11t.fecha))}${s11t.mano ? ', corregido a mano en Secundarios' : ''}.
         ${s11t.poco ? '<b class="neg">Queda poco para tostar.</b>' : ''}`}</p>`;
    return `<div class="expl">
      <div>
        <h4>POR QUÉ ESTE SUGERIDO</h4>
        <p>Hoy cierras con <b>${n0(f.teoricoHoy)}</b> bolsas: ${n0(f.stockAyer)} del cierre
        ${f.fechaStock ? 'del ' + esc(D.fechaCorta(f.fechaStock)) : 'anterior'} más
        ${n2(f.prodAyerQQ)} QQ producidos ese día (${n0(f.prodAyerB)} bolsas)${f.yaContado ? ', que no se suman porque ese conteo ya los trae' : ''},
        menos ${n0(f.ventaHoy)} que se venden hoy.</p>
        ${f.nivelado ? `<p><b>Producción nivelada.</b> La semana que viene pide ${n0(f.demanda)} bolsas
        (${dias}). Lo más parejo que se puede producir cada día que se produce, sin que el inventario baje de
        ${n0(f.seguridad)} bolsas (${p.colchon} d de colchón) ningún día, es <b>${n0(f.nivelDia)} bolsas</b>.
        Un pedido de un día reemplaza al promedio de ese día cuando es mayor.</p>` : ''}
        ${f.nivelado ? '' : `<p>Hay que llegar hasta la próxima corrida, o sea <b>${f.nDias} día${f.nDias > 1 ? 's' : ''}</b> de venta
        (${dias}), más <b>${p.colchon}</b> de colchón. En total el objetivo es cubrir
        <b>${f.objetivoDias} días</b>.</p>`}
        <p>${f.sugeridoQQ > 0
            ? `Faltan ${n0(Math.max(0, Math.min(f.necesidad, f.topeVida)))} bolsas, que a ${n0(f.rend)} bolsas por quintal y en múltiplos de ${n2(f.mult)} QQ dan <b>${n2(f.sugeridoQQ)} QQ</b>.`
            : (f.bajoLote
                ? `Faltan ${n0(f.necesidad)} bolsas, pero el lote más chico es ${n2(f.mult)} qq (${n0(f.mult * f.rend)} bolsas) y se pasaría de largo. Si aun así quieres hacerlo, escríbelo a mano.`
                : (f.necesidad <= 0 ? 'Con lo que ya hay alcanza, por eso no sugiere producir.'
                                    : 'El tope de vida útil no deja producir más por ahora.'))}</p>
        ${f.pedidos.length ? `<p><b>Pedidos especiales incluidos:</b> ${f.pedidos.map((p) =>
            `${n0(p.bolsas)} b para ${esc(p.cliente || 'sin cliente')}, entrega ${esc(D.fechaCorta(p.fecha))}`).join(' · ')}.
            Se producen con ${f.anticipacion} día${f.anticipacion === 1 ? '' : 's'} de anticipación.</p>` : ''}
        ${pS11T}
        ${f.faltaPedido > 0 ? `<p class="neg"><b>Ojo:</b> faltan ${n0(f.faltaPedido)} bolsas para cubrir el pedido.</p>` : ''}
        ${falta ? `<p class="neg"><b>Ojo:</b> con lo decidido, mañana cierras en ${n0(f.teoricoManana)} bolsas.</p>` : ''}
      </div>
      <div>
        <h4>EL CÁLCULO PASO A PASO</h4>
        <ul class="pasos">
          ${li('Stock de ayer', n0(f.stockAyer) + ' b')}
          ${li('Producción de ayer', n2(f.prodAyerQQ) + ' qq = ' + n0(f.prodAyerB) + ' b')}
          ${li('Venta de hoy', '− ' + n0(f.ventaHoy) + ' b')}
          ${li('<b>Teórico PM hoy</b>', '<b>' + n0(f.teoricoHoy) + ' b</b>', '')}
          ${li(f.nivelado ? 'Demanda de la semana' : `Demanda de ${f.nDias} día${f.nDias > 1 ? 's' : ''}`, n0(f.demanda) + ' b')}
          ${f.pedidoBolsas > 0 ? li('De eso, pedidos especiales', '<b>' + n0(f.pedidoBolsas) + ' b</b>') : ''}
          ${f.factorTemp && Math.abs(f.factorTemp - 1) >= 0.005 ? li('Factor de temporada' + (f.factorTempAuto ? ' (diciembre)' : ''), 'venta × ' + f.factorTemp.toFixed(2)) : ''}
          ${(f.fechasEsp || []).map((x) => li('Fecha especial ' + esc(D.fechaCorta(x.fecha)), 'venta × ' + x.factor.toFixed(2) + ' (' + (x.factor >= 1 ? '+' : '') + Math.round((x.factor - 1) * 100) + ' %)')).join('')}
          ${li(`Stock de seguridad (${p.colchon} d)`, n0(f.seguridad) + ' b')}
          ${li('Necesidad', n0(f.necesidad) + ' b')}
          ${f.nivelado ? li('Nivel diario', n0(f.nivelDia) + ' b')
            : li(`Tope por vida útil (${p.cobMax} d)`, n0(f.topeVida) + ' b')}
          ${f.tempQQ > 0 ? li('Sugerido normal', n2(f.sugeridoNormalQQ) + ' QQ', '') + li('+ Temporada (pedido especial)', n2(f.tempQQ) + ' QQ', '') : ''}
          ${li('<b>Sugerido</b>', '<b>' + n2(f.sugeridoQQ) + ' QQ</b>', '')}
          ${li('Decidido', n2(f.decididoQQ) + ' QQ', '')}
          ${li('<b>Teórico PM mañana</b>', `<b class="${f.teoricoManana < 0 ? 'neg' : ''}">${n0(f.teoricoManana)} b</b>`)}
          ${li('Cobertura resultante', f.cobertura == null ? '—' : n1(f.cobertura) + ' días')}
          ${liS11T}
        </ul>
        <p class="dim" style="font-size:.82rem;margin-top:8px">
          Vida útil ${p.vidaUtil} días, con ${p.minDespacho} de mínimo al despachar.</p>
      </div></div>`;
  }

  // ================= INVENTARIO =================
  /* Para calcular el miércoles se parte del cierre del martes más lo que se
     produjo el martes, y se le resta la venta promedio del miércoles. */
  function pintarInventario() {
    const r = reg(), t = calc(), P = D.estado.params;
    const ctx = t.ctx;
    const dStock = ctx.fStock ? D.fechaCorta(ctx.fStock) : 'sin día previo';
    const dProd = D.fechaCorta(ctx.fProd);
    const dHoy = D.fechaCorta(ui.fecha);

    $('#invTit').innerHTML = `Inventario para producir el <b>${esc(dHoy)}</b>`;
    $('#theadInv').innerHTML = `<tr>
      <th class="l">Clave</th>
      <th>STOCK AYER<span class="sub2">${esc(dStock)}</span></th>
      <th>PROD AYER QQ<span class="sub2">${esc(dProd)}</span></th>
      <th>BOLSAS<span class="sub2">QQ × rendimiento</span></th>
      <th>CONSUMO HOY<span class="sub2">promedio ${esc(D.nombreDia(ui.fecha).toLowerCase())}</span></th>
      <th>TEÓRICO PM<span class="sub2">stock + bolsas − consumo</span></th>
      <th>INV PM<span class="sub2">${esc(dHoy)}</span></th>
      <th>DIFERENCIA<span class="sub2">teórico − inv</span></th></tr>`;

    $('#tbodyInv').innerHTML = t.filas.map((f) => {
      const dif = f.difVenta;
      const difTxt = dif == null ? '' : (dif > 0 ? '+' : '') + n0(dif);
      const difCls = dif == null ? 'dim' : (Math.abs(dif) > f.rend ? 'neg' : 'dim');
      const difTit = dif == null ? '' : (dif > 0 ? 'vendió más que el promedio' : (dif < 0 ? 'vendió menos que el promedio' : 'igual al promedio'));
      return `<tr>
        <td class="l clave">${esc(f.clave)}${f.yaContado ? '<span class="mini">prod. ya contada</span>' : ''}</td>
        <td><input class="inqq ${f.stockEsAuto ? 'auto' : ''}" style="width:98px" inputmode="numeric"
            data-stock="${esc(f.clave)}" value="${r.stockAyer[f.clave] == null ? '' : r.stockAyer[f.clave]}"
            placeholder="${f.stockAyer ? n0(f.stockAyer) : '0'}" aria-label="Stock de ayer ${esc(f.clave)}"></td>
        <td><input class="inqq ${f.prodEsAuto ? 'auto' : ''}" inputmode="decimal"
            data-prodayer="${esc(f.clave)}" value="${r.prodAyer[f.clave] == null ? '' : r.prodAyer[f.clave]}"
            placeholder="${f.prodAyerQQ ? n2(f.prodAyerQQ) : '0'}" aria-label="Producción de ayer ${esc(f.clave)}"></td>
        <td class="num ${f.yaContado ? 'tach' : 'dim'}" title="${f.yaContado ? 'No se suma: ese conteo ya la trae adentro' : ''}">${n0(f.prodAyerBruto)}</td>
        <td class="num ${f.pedidoHoy > 0 ? 'conped' : 'dim'}" title="${f.pedidoHoy > 0
          ? 'Incluye ' + n0(f.pedidoHoy) + ' bolsas de pedidos especiales' : ''}">${n0(f.ventaHoy)}${f.pedidoHoy > 0 ? ' *' : ''}</td>
        <td class="num"><b>${n0(f.teoricoHoy)}</b></td>
        <td><input class="inqq" style="width:98px" inputmode="numeric" data-invpm="${esc(f.clave)}"
            value="${f.invPM == null ? '' : f.invPM}" aria-label="INV PM ${esc(f.clave)}"></td>
        <td class="num ${difCls}" title="${esc(difTit)}">${difTxt}</td>
      </tr>`;
    }).join('');

    // --- avisos ---
    const av = [];
    const sinStock = t.filas.filter((f) => !f.stockAyer).length;
    const sinInv = t.filas.filter((f) => f.invPM == null).length;
    if (!ctx.fStock) av.push(['warn', 'No hay un día anterior guardado',
      'El STOCK AYER sale en blanco. Escríbelo a mano o guarda primero el día anterior.']);
    else if (sinStock) av.push(['warn', `${sinStock} claves sin stock de ayer`,
      `Se toman como cero. El dato viene del INV PM del ${dStock}.`]);
    /* Las dos columnas pueden venir de días distintos: el conteo del domingo se
       captura el lunes, así que el lunes el stock sale del sábado y la
       producción del domingo. Se dice, para que no parezca un error. */
    if (ctx.fStock && ctx.fStock !== ctx.fProd) {
      av.push(['', `El STOCK AYER es del ${dStock} y la PROD AYER del ${dProd}`,
        `No hay conteo guardado del ${dProd}. La producción siempre sale del día anterior, `
        + 'así que la columna está bien; el stock se queda en el último conteo que haya. '
        + `En cuanto se capture el conteo del ${dProd}, las dos columnas van a decir lo mismo.`]);
    }
    const pedHoy = t.filas.filter((f) => f.pedidoHoy > 0);
    if (pedHoy.length) {
      const cortos = pedHoy.filter((f) => f.teoricoHoy <= 0);
      av.push([cortos.length ? 'warn' : '', `El consumo de hoy trae ${n0(pedHoy.reduce((a, f) => a + f.pedidoHoy, 0))} bolsas de pedidos especiales`,
        pedHoy.map((f) => `${f.clave} ${n0(f.pedidoHoy)} b`).join(' · ')
        + (cortos.length ? `. En ${cortos.map((f) => f.clave).join(', ')} el teórico PM queda en cero: puede no alcanzar.` : '. Van marcadas con * en CONSUMO HOY.')]);
    }
    if (sinInv === t.filas.length) av.push(['', 'Falta el INV PM de hoy',
      'Es el conteo del cierre. Léelo de la foto o impórtalo; sirve para medir la venta real contra el promedio.']);
    ponerAvisos($('#avisosInv'), av.map(([c, h, p2]) => `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${esc(p2)}</p></div>`).join(''));

    $('#pistaInv').innerHTML = 'Los números en gris de <b>STOCK AYER</b> y <b>PROD AYER</b> se toman solos del día anterior. '
      + 'Si escribes encima, ese valor manda y queda en blanco sobre el fondo.';
    pintarDiferenciados(r, P);
  }

  /** Las claves que se arman sumando varias presentaciones de la hoja. */
  function pintarDiferenciados(r, P) {
    const dif = (P.diferenciados || []).filter((d) => d.activo !== false);
    if (!dif.length) { $('#difCont').innerHTML = ''; return; }
    const { detalle } = D.aplicarDiferenciados(P, r.crudo || {});
    const hayFoto = Object.keys(r.crudo || {}).length > 0;

    const filas = detalle.map((d) => {
      const partes = d.partes.map((p) => {
        const f = p.div !== 1 ? `${p.clave}×${n2(p.mult)}/${p.div}` : (p.mult !== 1 ? `${p.clave}×${n2(p.mult)}` : p.clave);
        const v = p.crudo == null ? '—' : n0(p.crudo);
        return `<span class="parte"><b>${esc(f)}</b><i>${v}</i><em>${p.aporte == null ? '' : n1(p.aporte)}</em></span>`;
      }).join('');
      return `<tr>
        <td class="l clave">${esc(d.destino)}</td>
        <td class="l">${partes}</td>
        <td class="num"><b>${d.total == null ? '—' : n0(d.total)}</b></td></tr>`;
    }).join('');

    $('#difCont').innerHTML = `<div class="card" style="margin-top:14px;padding:0;overflow:hidden">
      <div style="padding:12px 16px">
        <h3 style="margin:0 0 4px">Productos diferenciados</h3>
        <p class="sub" style="margin:0">
          Presentaciones distintas del mismo producto. El INV PM de estas claves sale de sumar sus partes
          tal como vienen en la hoja; el total se aproxima al entero de abajo.
          ${hayFoto ? '' : 'Se llenan al leer la foto o al importar el Excel del inventario.'}
        </p>
      </div>
      <div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0">
        <table><thead><tr><th class="l">Clave</th><th class="l">Partes · valor · aporte</th><th>Total INV PM</th></tr></thead>
        <tbody>${filas}</tbody></table></div></div>`;
  }

  /* El conteo de CZ5, por empaque. Va en Cálculos, no en Inventario: se
     alimenta de corrido y tenerlo acá evita el ir y venir entre pestañas.
     Igual se guarda en el día, no en la hoja suelta de los cálculos. */
  function pintarCz5() {
    const cont = $('#cz5Cont');
    if (!cont) return;
    const V = window.Venta;
    const d = V.cz5De(ui.fecha);
    const fila = (x) => {
      const v = Number(d.puesto[x.id]) || 0;
      return `<tr>
        <td class="l clave">${esc(x.nombre)}<span class="mini">${esc(x.unidad)}</span></td>
        <td><input class="inqq" inputmode="decimal" data-cz5="${esc(x.id)}"
          value="${d.puesto[x.id]}" aria-label="${esc(x.nombre)} en ${esc(x.unidad)}"></td>
        <td class="num dim">${v ? n0(v * x.uni) : ''}</td></tr>`;
    };
    const emp = V.CZ5.filter((x) => x.empaque).map(fila).join('');
    const con = V.CONTEO.map(fila).join('');
    const nota = d.fAyer
      ? `el cierre del ${esc(D.fechaCorta(d.fAyer))}`
      : 'todavía no hay un día anterior con conteo';
    cont.innerHTML = `<div class="lcols">
      <div class="tablabox">
        <table>
          <thead><tr><th class="l">Lo que entró</th><th>Cantidad</th><th>Unidades</th></tr></thead>
          <tbody>
            <tr><td class="l clave">Inventario AM<span class="mini">${nota}</span></td>
              <td class="num dim">${d.amUni ? `${n2(d.amP)} parr` : '—'}</td>
              <td class="num dim">${d.amUni ? n0(d.amUni) : '—'}</td></tr>
            ${emp}
          </tbody>
          <tfoot><tr class="totales"><td class="l">DISPONIBLE</td><td></td>
            <td class="num"><b>${d.dispUni ? n0(d.dispUni) : '—'}</b></td></tr></tfoot>
        </table></div>
      <div class="tablabox">
        <table>
          <thead><tr><th class="l">Conteo de la tarde</th><th>Cantidad</th><th>Unidades</th></tr></thead>
          <tbody>${con}</tbody>
          <tfoot><tr class="totales"><td class="l">INV PM</td>
            <td class="num">${d.invUni ? `${n2(d.invP)} parr` : ''}</td>
            <td class="num"><b>${d.invUni ? n0(d.invUni) : '—'}</b></td></tr></tfoot>
        </table></div>
      </div>
      <div class="kpis" style="margin-top:12px">
        ${kpi('Disponible del día', d.dispUni ? n0(d.dispUni) : '—')}
        ${kpi('Quedó en el conteo', d.invUni ? n0(d.invUni) : '—')}
        ${kpi('Venta del día', d.venta == null ? '—' : n0(d.venta), d.venta != null && d.venta < 0 ? 'alerta' : '')}
        ${kpi('En parrillas', d.ventaP == null ? '—' : n2(d.ventaP))}
      </div>
      ${d.venta != null && d.venta < 0 ? `<div class="aviso warn" style="margin-top:10px">
        <h4>La venta sale negativa</h4><p>Quedó más de lo que había disponible. Suele ser que
        falte anotar lo que se empacó hoy, o que el conteo de ayer haya quedado corto.</p></div>` : ''}
      ${bloqueCz3Cz5()}`;
    pintarEmpaque();
  }

  /* El CZ3 / CZ5 de perchas va pegado al conteo: es la misma conversación
     —cuánto CZ3 hay y cuánto se vuelve CZ5— y separarlos obligaba a bajar. */
  function bloqueCz3Cz5() {
    const S = window.Secundarios;
    const datos = S.leer();
    const cz = S.calcCz(datos.cz || {}, ui.fecha);
    const inCz = (k, lbl) => `<input class="inqq" inputmode="decimal" enterkeyhint="next"
      data-scz="${k}" value="${esc((datos.cz || {})[k] ?? '')}" aria-label="${esc(lbl)}">`;
    const lineas = [
      ['20CZ3', inCz('parr20', 'Parrillas de 20CZ3'), 'parrillas', `${n2(cz.b20)} bolsas`, ''],
      ['CZ3 perchas (OH)', inCz('ohBolsas', 'Perchas OH'), 'perchas', `${n2(cz.ohParr)} parrillas`, ''],
      [`Producción PM${cz.turnoPM ? ` · ${cz.turnoPM}` : ''}`, inCz('prodQQ', 'Quintales producidos PM'), 'QQ',
        `${n2(cz.prodBolsas)} perchas`,
        cz.manual ? 'escrito a mano' : (cz.prodQQauto ? `del reparto: ${n2(cz.prodQQauto)} QQ` : 'sin reparto ese día')],
      ['Empacar CZ5', inCz('cz5Bolsas', 'Perchas a empacar de CZ5'), 'perchas', `${n2(cz.cz5Parr)} parrillas`, '<span id="empDeDonde">sugerido: calculando…</span>'],
      ['Empacar 20CZ3', inCz('empacar', 'Perchas de CZ3 a empacar como 20CZ3'), 'perchas', '', ''],
    ];
    return `<h4 class="subrot" style="margin-top:18px">CZ3 / CZ5 (0134)</h4>
      <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
        Una percha son ${S.PERCHA} parrillas; un quintal de CZ3 da ${n0(cz.rend)} bolsas y
        ${S.CZ3_POR_PERCHA} bolsas hacen una percha.
      </p>
      <div class="tablabox"><table>
        <thead><tr><th class="l">Fila</th><th>OH</th><th class="l">Unidad</th>
          <th class="l">Equivale a</th><th class="l">De dónde</th></tr></thead>
        <tbody>${lineas.map(([n, inp, u, eq, de]) => `<tr>
          <td class="l clave">${esc(n)}</td><td>${inp}</td><td class="l dim">${esc(u)}</td>
          <td class="l dim">${esc(eq)}</td><td class="l dim">${String(de).startsWith('<span id="empDeDonde"') ? de : esc(de)}</td></tr>`).join('')}
        </tbody></table></div>
      <div class="kpis" style="margin-top:12px">
        ${kpi('Total perchas CZ3', n2(cz.total))}
        ${kpi('Quedan tras CZ5', n2(cz.quedan), cz.quedan < 0 ? 'alerta' : '')}
        ${kpi('Libres tras empacar', n2(cz.libres), cz.libres < 0 ? 'alerta' : 'bien')}
      </div>
      <div id="empSug" style="margin-top:16px"></div>`;
  }

  /* ---------- Sugerido de empaque de CZ5 ----------
     Sale del historial de ventas del Centro (bodega + despacho, por día y clave): la venta
     promedio de los dos días que siguen al día a producir, por día de la semana, en las últimas
     N semanas (parámetro, 12 por defecto). Menos lo que quedó en el conteo:
       Máximo   = día 1 + día 2 − OH
       Promedio = día 1 + 50 % del día 2 − OH
       Mínimo   = día 1 − OH
     Unidades ÷ 55 por parrilla (tabla madre) = parrillas; ÷ 12 = perchas, al entero de arriba. */
  const EMP_CLAVES = { CZ5: 1, '20CZ5': 20 };
  const empCache = {};
  function empCfg() { const p = D.estado.params; return (p.empaqueCz5 = p.empaqueCz5 || { semanas: 12 }); }
  function pintarEmpaque() {
    const el = $('#empSug'); if (!el) return;
    const RV = window.RZVentas, S = window.Secundarios;
    if (!RV) { el.innerHTML = '<p class="dim">El historial de ventas no cargó. Abre la app desde el Centro de Control.</p>'; return; }
    const cfg = empCfg(), semanas = Math.max(1, Number(cfg.semanas) || 12);
    const d1 = ui.empDia1 && ui.empDia1 > ui.fecha ? ui.empDia1 : RV.siguienteDia(ui.fecha);
    const d2 = RV.siguienteDia(d1);
    const oh = Number(window.Venta.cz5De(ui.fecha).invUni) || 0;
    let uxp = 55; try { uxp = (window.RZRend && window.RZRend.bxp('CZ5')) || 55; } catch (_) {}
    const llave = [ui.fecha, d1, semanas].join('|');
    const dibujar = (r) => {
      const [a, b] = r;
      const dia = (x) => (x.prom == null ? null : Math.round(x.prom));
      const v1 = dia(a), v2 = dia(b);
      const rangos = v1 == null ? [] : [
        ['Máximo', 'mañana + siguiente − OH', v1 + (v2 || 0) - oh],
        ['Promedio', 'mañana + 50 % del siguiente − OH', v1 + Math.round((v2 || 0) / 2) - oh],
        ['Mínimo', 'mañana − OH', v1 - oh],
      ].map(([n, f, u]) => ({ n, f, u, parr: u > 0 ? u / uxp : 0, perchas: u > 0 ? Math.ceil(u / uxp / S.PERCHA) : 0 }));
      const prom = rangos.find((x) => x.n === 'Promedio');
      const dd = $('#empDeDonde');
      if (dd) dd.innerHTML = prom ? `sugerido: <b>${n0(prom.perchas)}</b> perchas <button class="btn sec mini" data-empusar="${prom.perchas}" title="Poner ${prom.perchas} perchas en Empacar CZ5 (promedio del sugerido de empaque)">Usar</button>` : 'sin historial de ventas';
      const nom = (f) => D.fechaCorta ? D.fechaCorta(f) : f;
      /* Venta en QQ: 1,550 unidades por QQ, al 0.5 más cercano. */
      const aQQ = (u) => { const q = Math.round((u / CZ5_UXQ) * 2) / 2; return q.toLocaleString('es-GT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
      const st = RV.estado();
      el.innerHTML = `<h4 class="subrot">Sugerido de empaque CZ5</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">Venta promedio de CZ5 (bodega + despacho, con 20CZ5 × 20) del mismo día de la semana en las últimas semanas, menos lo que quedó en el conteo. ${uxp} por parrilla y ${S.PERCHA} parrillas por percha.${st.nube === 'sin-clave' ? ' <b>Este equipo no tiene la clave de la nube</b>: ponla en Pedidos › Ajustes.' : st.nube === 'error' ? ' <b>Sin conexión a la nube</b>; se usa lo guardado en este equipo.' : ''}</p>
        <div class="fila" style="gap:12px;margin-bottom:10px;flex-wrap:wrap">
          <label class="dim">Mañana <input type="date" class="inqq" style="width:150px" data-emp="dia1" value="${esc(d1)}" aria-label="Primer día a cubrir"></label>
          <label class="dim">Semanas <input class="inqq" inputmode="numeric" style="width:70px" data-emp="semanas" value="${esc(semanas)}" aria-label="Semanas del promedio"></label>
        </div>
        <div class="lcols">
          <div class="tablabox"><table>
            <thead><tr><th class="l">Día</th><th>Venta promedio</th><th title="Unidades ÷ ${CZ5_UXQ} por QQ, al medio quintal más cercano">QQ</th></tr></thead>
            <tbody>
              <tr><td class="l clave">Mañana<span class="mini">${esc(nom(d1))} · ${a.n} días</span></td><td class="num"><b>${v1 == null ? '—' : n0(v1)}</b></td><td class="num"><b>${v1 == null ? '—' : aQQ(v1)}</b></td></tr>
              <tr><td class="l clave">Siguiente<span class="mini">${esc(nom(d2))} · ${b.n} días</span></td><td class="num"><b>${v2 == null ? '—' : n0(v2)}</b></td><td class="num"><b>${v2 == null ? '—' : aQQ(v2)}</b></td></tr>
              <tr><td class="l clave">OH<span class="mini">quedó en el conteo</span></td><td class="num">${oh ? n0(oh) : '—'}</td><td class="num">${oh ? aQQ(oh) : '—'}</td></tr>
            </tbody></table></div>
          <div class="tablabox"><table>
            <thead><tr><th class="l">A empacar</th><th>Unidades</th><th>Parrillas</th><th>Perchas</th></tr></thead>
            <tbody>${rangos.length ? rangos.map((x) => `<tr${x.n === 'Promedio' ? ' class="totales"' : ''}><td class="l clave">${esc(x.n)}<span class="mini">${esc(x.f)}</span></td>
              <td class="num">${x.u > 0 ? n0(x.u) : '<span class="dim">no hace falta</span>'}</td><td class="num">${x.u > 0 ? n2(x.parr) : ''}</td><td class="num"><b>${x.u > 0 ? n0(x.perchas) : '0'}</b></td></tr>`).join('')
              : '<tr><td class="l dim" colspan="4">Sin historial de ventas para esos días.</td></tr>'}</tbody></table></div>
        </div>`;
    };
    if (empCache[llave]) { dibujar(empCache[llave]); return; }
    el.innerHTML = '<h4 class="subrot">Sugerido de empaque CZ5</h4><p class="dim">Calculando con el historial de ventas…</p>';
    Promise.all([d1, d2].map((f) => RV.promedioDia({ claves: EMP_CLAVES, fecha: f, semanas, antesDe: ui.fecha })))
      .then((r) => { empCache[llave] = r; if ($('#empSug')) dibujar(r); })
      .catch((e) => { el.innerHTML = `<p class="dim">No se pudo leer el historial de ventas: ${esc(e.message || e)}</p>`; });
  }

  /** Mete en el día lo que vino de la foto o del Excel del inventario. */
  function aplicarCrudo(crudo, fecha) {
    const r = D.registro(fecha);
    r.crudo = { ...(r.crudo || {}), ...crudo };
    const { inv } = D.aplicarDiferenciados(D.estado.params, r.crudo);
    let n = 0;
    Object.entries(inv).forEach(([c, v]) => { if (c in r.invPM) { r.invPM[c] = v; n++; } });
    D.guardarDias();
    return n;
  }

  // ================= PROMEDIOS =================
  /* Promedios que calcula Pedidos con los crudos semanales: se comparan con
     los de aquí y se aplican con un botón. */
  function pintarPromCrudos() {
    const PC = window.PromCrudos, box = $('#promCrudos');
    if (!PC || !box) return;
    const { prom, madres, aplicado } = PC.guardado();
    if (!prom) {
      box.innerHTML = `<div class="card" style="margin-bottom:14px"><h3>Promedios de los crudos semanales</h3>
        <p class="sub">${PC.estado.error === 'sin-clave' || !(window.PedidosExt && window.PedidosExt.clave())
          ? 'Para recibirlos pon la clave de nube de Pedidos en Parámetros → «Pedidos en su propia app».'
          : PC.estado.error ? 'No se pudo leer la nube de Pedidos: ' + esc(PC.estado.error)
          : 'Todavía no hay. Se calculan en la app Pedidos (Ajustes → Crudos semanales) con los crudos de despacho y bodega.'}</p>
        <div class="fila"><button class="btn sec" type="button" id="btnPromCrudosLeer">Buscar ahora</button></div></div>`;
      return;
    }
    const { porClave, sin } = PC.calcular(prom, madres);
    const claves = D.productos().filter((p) => porClave[p.clave]);
    const nuevo = aplicado === prom._u;
    const inf = PC.guardado().aplicadoInfo;
    const banner = inf && inf.cuando ? (inf.deshecho
      ? `<div class="aviso warn" style="margin:8px 0"><b>Se deshizo</b> el promedio aplicado el ${esc(D.fechaHora(inf.cuando))}. Están los promedios de antes; puedes volver a aplicarlo con el botón.</div>`
      : `<div class="aviso ok" style="margin:8px 0"><b>Promedio aplicado${inf.auto ? ' automáticamente' : ''}</b> el ${esc(D.fechaHora(inf.cuando))}${inf.desde ? ` · venta del ${esc(D.fechaCorta(inf.desde))} al ${esc(D.fechaCorta(inf.hasta))}` : ''} · ${n0(inf.cambian != null ? inf.cambian : inf.n)} claves cambiaron. ${inf.antes ? '<button class="btn sec mini" type="button" id="btnPromCrudosDeshacer">Deshacer</button>' : ''}</div>`) : '';
    const celda = (a, b) => { const d = b - a; return `<td class="num">${n0(b)}${a !== b ? `<span class="mini" style="color:${d > 0 ? 'var(--ok, #00d98a)' : 'var(--warn, #f5b301)'}">${d > 0 ? '+' : ''}${n0(d)}</span>` : ''}</td>`; };
    const cambian = claves.filter((p) => (D.estado.prom[p.clave] || [0, 0, 0, 0, 0, 0, 0]).some((v, i) => Math.round(v || 0) !== porClave[p.clave].fila[i])).length;
    box.innerHTML = `<div class="card" style="margin-bottom:14px"><h3>Promedios de los crudos semanales</h3>
      <p class="sub">Despacho de ${esc(D.fechaCorta(prom.desde))} a ${esc(D.fechaCorta(prom.hasta))} (${esc((prom.archivos || []).join(', '))}), ${prom.origen === 'Documentos' ? 'calculado en Documentos' : 'leído en Pedidos'} el
        ${esc(D.fechaHora(prom.cargado))}. Suma de las 4 semanas por día de «Verificado Fecha», con cambios y reposiciones,
        ÷ días de ese día de la semana en que salió cada código (como AJ de PROM_VD). Las presentaciones se juntan en su clave madre.</p>
      ${banner}
      <div class="fila"><button class="btn" type="button" id="btnPromCrudosAplicar" ${cambian ? '' : 'disabled'}>${nuevo && !cambian ? 'Aplicados' : `Aplicar a ${n0(cambian)} claves`}</button>
        <button class="btn sec" type="button" id="btnPromCrudosLeer">Buscar ahora</button>
        <span class="dim" style="font-size:12.5px">${sin.length ? `Sin clave en Producción: ${esc(sin.join(', '))}` : ''}</span></div>
      <details style="margin-top:10px"><summary style="cursor:pointer">Comparar con los actuales (${n0(claves.length)} claves)</summary>
      <div class="tablabox" style="margin-top:8px;max-height:420px"><table><thead><tr><th class="l">Clave</th><th class="l">Códigos</th>${D.DIAS.map((d) => `<th>${d.slice(0, 3)}</th>`).join('')}</tr></thead><tbody>
        ${claves.map((p) => { const a = D.estado.prom[p.clave] || [0, 0, 0, 0, 0, 0, 0], b = porClave[p.clave]; return `<tr><td class="l clave">${esc(p.clave)}</td><td class="l dim" style="font-size:11.5px">${esc(b.cods.join(', '))}</td>${b.fila.map((v, i) => celda(Math.round(a[i] || 0), v)).join('')}</tr>`; }).join('')}
      </tbody></table></div><p class="dim" style="font-size:12px;margin-top:6px">En chico, la diferencia contra el promedio actual.</p></details></div>`;
  }
  document.addEventListener('click', async (e) => {
    if (e.target.id === 'btnPromCrudosLeer') { e.target.disabled = true; await window.PromCrudos.traer(); pintarPromCrudos(); }
    if (e.target.id === 'btnPromCrudosDeshacer') {
      if (!confirm('¿Volver a los promedios que había antes de aplicar los de los crudos semanales?')) return;
      window.PromCrudos.deshacer(); pintarPromedios(); if (ui.tab === 'prod') pintarProduccion(); aviso('Se regresó a los promedios anteriores.');
    }
    if (e.target.id === 'btnPromCrudosAplicar') {
      const { prom, madres } = window.PromCrudos.guardado();
      const n = window.PromCrudos.aplicar(window.PromCrudos.calcular(prom, madres).porClave);
      pintarPromedios(); aviso(`Promedios de ${n} claves actualizados con los crudos semanales.`);
    }
  });

  function pintarPromedios() {
    pintarPromCrudos();
    if (window.PromCrudos && !pintarPromedios.pedido) { pintarPromedios.pedido = true; window.PromCrudos.traer().then(pintarPromCrudos); }
    $('#theadProm').innerHTML = `<tr><th class="l">Clave</th>${D.DIAS.map((d) => `<th>${d.slice(0, 3)}</th>`).join('')}<th>Semana</th></tr>`;
    $('#tbodyProm').innerHTML = D.productos().map((p) => {
      const fila = D.estado.prom[p.clave] || [0, 0, 0, 0, 0, 0, 0];
      const tot = fila.reduce((a, b) => a + (Number(b) || 0), 0);
      return `<tr><td class="l clave">${esc(p.clave)}</td>
        ${D.DIAS.map((d, i) => `<td><input class="inqq" style="width:82px" inputmode="numeric"
          data-prom="${esc(p.clave)}" data-dia="${i}" value="${fila[i] ?? 0}" aria-label="${esc(p.clave)} ${d}"></td>`).join('')}
        <td class="num dim">${n0(tot)}</td></tr>`;
    }).join('');
  }

  // ================= PEDIDOS ESPECIALES =================
  const ETIQ_PED = {
    pendiente: { txt: 'Pendiente', chip: 'ok' },
    hoy: { txt: 'Se produce hoy', chip: 'vida' },
    vencido: { txt: 'Vencido', chip: 'falta' },
    entregado: { txt: 'Entregado', chip: 'nada' },
    cancelado: { txt: 'Cancelado', chip: 'nada' },
  };

  /** Si hoy es el último día para producir ese pedido. */
  function tocaHoy(p) {
    if (D.estadoPedido(p) !== 'pendiente') return false;
    const ant = C.anticipacionDe(D.estado.params, p.clave);
    const plantas = C.plantasDe(D.estado.params, p.clave);
    const limite = D.sumarDias(p.fecha, -ant);
    return limite <= ui.fecha || limite < C.proximaCorrida(D.estado.params, ui.fecha, plantas);
  }

  /**
   * Lo que se puede pedir: primero las presentaciones con que llegan los
   * pedidos —ordenadas por uso, así lo frecuente queda arriba— y después las
   * claves del catálogo que no tienen presentación, para que nada quede sin
   * poder pedirse. El valor lleva el prefijo que dice cuál de las dos es.
   */
  /**
   * La lista del campo de clave: sólo la clave, nada más. La descripción y a
   * qué clave madre va salen debajo una vez elegida, que es cuando sirven; en
   * la lista sólo estorbaban para encontrar lo que se busca.
   */
  function opcionesPedido() {
    const conPres = new Set();
    /* Las apagadas no se ofrecen, pero se siguen reconociendo al teclearlas:
       los pedidos viejos guardan su código. */
    const pres = D.presentacionesPorUso().filter((p) => p.activa !== false).map((p) => {
      if (p.clave) conPres.add(p.clave);
      return `<option value="${esc(p.cod)}"></option>`;
    }).join('');
    const sueltas = D.activos().filter((p) => !conPres.has(p.clave))
      .map((p) => `<option value="${esc(p.clave)}"></option>`).join('');
    return pres + sueltas;
  }

  /** Lo elegido en el formulario, ya resuelto a presentación o clave suelta. */
  /**
   * Lo escrito en el campo de clave, resuelto. Se compara sin distinguir
   * mayúsculas —nadie va a teclear `CZ5Gr` con la G grande— y primero contra
   * las presentaciones, que son las que se piden; si no, contra el catálogo.
   */
  function elegidoPedido() {
    const v = String($('#pdClave').value || '').trim().toLowerCase();
    if (!v) return null;
    const p = D.presentaciones().find((x) => String(x.cod).toLowerCase() === v);
    if (p) return { pres: p, clave: p.clave, uxb: p.uxb || 1 };
    const c = D.activos().find((x) => String(x.clave).toLowerCase() === v);
    if (c) return { pres: null, clave: c.clave, uxb: 1 };
    return null;
  }

  /** La pista bajo el formulario: en qué se convierte lo que se está pidiendo. */
  /**
   * En qué puede venir la cantidad de ese producto. Las unidades van siempre:
   * hay panes que se empacan de a uno (bolsa 1 × 1) y clientes que piden por
   * pan aunque la bolsa lleve más. Las parrillas, sólo si el catálogo dice
   * cuántas bolsas caben: ofrecer una unidad que no se puede convertir sería
   * mentir. Cuando la bolsa lleva varios panes, las unidades van primero,
   * como antes; si lleva uno, las bolsas siguen siendo lo de siempre.
   */
  function unidadesPedido(el) {
    const out = [['bol', 'Bolsas']];
    if (el && el.uxb > 1) out.unshift(['uni', 'Unidades']);
    else out.push(['uni', 'Unidades']);
    if (el && el.pres && el.pres.bxp > 0) out.push(['parr', 'Parrillas']);
    return out;
  }

  /** La cantidad escrita, pasada a bolsas y unidades. */
  function convertirPedido(el, cant, unidad) {
    const uxb = el && el.pres ? Math.max(1, Number(el.pres.uxb) || 1) : 1;
    const bxp = el && el.pres ? Number(el.pres.bxp) || 0 : 0;
    let bolsas;
    if (unidad === 'uni') bolsas = Math.ceil(cant / uxb);
    else if (unidad === 'parr' && bxp > 0) bolsas = Math.round(cant * bxp);
    else bolsas = Math.round(cant);
    return { bolsas, unidades: unidad === 'uni' ? Math.round(cant) : bolsas * uxb, uxb, bxp };
  }

  function pistaPedido() {
    const el = elegidoPedido();
    const cant = Math.max(0, Number($('#pdBolsas').value) || 0);
    const ops = unidadesPedido(el);
    const antes = $('#pdUnidad').value;
    $('#pdUnidad').innerHTML = ops.map(([id, t]) => `<option value="${id}">${t}</option>`).join('');
    /* Se respeta lo elegido si ese producto lo admite; si no, la primera. */
    $('#pdUnidad').value = ops.some(([id]) => id === antes) ? antes : ops[0][0];
    const unidad = $('#pdUnidad').value;

    if (!el) {
      const esc0 = String($('#pdClave').value || '').trim();
      /* Un código que no está no es un callejón: casi siempre es una
         presentación nueva que todavía nadie dio de alta. */
      $('#pdPista').innerHTML = esc0
        ? `No encuentro <b>${esc(esc0)}</b> en el catálogo.
           <button class="btn ghost mini" type="button" id="btnPresNueva"
             data-cod="${esc(esc0)}" style="margin-left:6px">Crear esta presentación</button>`
        : 'Tecleá la clave o desplegá el listado.';
      return;
    }
    /* Lo tecleado se endereza a como se llama de verdad la clave: se escribe
       `cz5gr` y queda `CZ5Gr`, que es lo que después se lee en la tabla. */
    const cod = el.pres ? el.pres.cod : el.clave;
    if ($('#pdClave').value !== cod && document.activeElement !== $('#pdClave')) {
      $('#pdClave').value = cod;
    }
    const c = convertirPedido(el, cant, unidad);
    /* La descripción salió del listado, así que acá es donde confirma que se
       eligió lo que se quería. */
    const partes = [];
    if (el.pres && el.pres.desc) partes.push(`<b>${esc(el.pres.desc)}</b>`);
    if (cant) {
      const dicho = { uni: `${n0(cant)} unidades`, bol: `${n0(cant)} bolsas`,
        parr: `${n2(cant)} parrillas` }[unidad];
      const resto = [];
      if (unidad !== 'bol') {
        resto.push(c.uxb === 1 && unidad === 'uni'
          ? `<b>${n0(c.bolsas)} bolsas</b> de un pan` : `<b>${n0(c.bolsas)} bolsas</b>`);
      }
      if (unidad !== 'uni' && c.uxb > 1) resto.push(`${n0(c.unidades)} unidades`);
      if (unidad !== 'parr' && c.bxp > 0) resto.push(`${n2(C.redondea(c.bolsas / c.bxp, 2))} parrillas`);
      partes.push(resto.length ? `${dicho} = ${resto.join(' · ')}` : `<b>${dicho}</b>`);
    }
    /* Cuánto de eso le llega de verdad a la clave madre: la bolsa del cliente
       y la de producción casi nunca son del mismo tamaño. */
    const eq = el.pres ? D.equivalenciaDe(el.pres.cod) : 1;
    partes.push(el.clave
      ? (eq !== 1 && cant
        ? `va a <b>${esc(el.clave)}</b> como <b>${n2(C.redondea(c.bolsas * eq, 2))} bolsas</b> (× ${n2(eq)})`
        : `va a <b>${esc(el.clave)}</b>`)
      : '<b>no entra al cálculo de producción</b>');
    $('#pdPista').innerHTML = partes.join(' · ')
      + '. La fecha y el cliente se quedan puestos para seguir agregando.';
  }

  function pintarPedidos() {
    /* Con los pedidos en la app Pedidos, esta pestaña sólo muestra lo que se
       tomó de allá: no se captura ni se edita aquí. */
    const ext = window.PedidosExt && window.PedidosExt.activo();
    $('#pPed').classList.toggle('externo', !!ext);
    $('#pedExtBanda').innerHTML = ext ? `<div class="aviso"><h4>Los pedidos viven en la app Pedidos</h4>
      <p>Aquí se ven los que se tomaron de allá (${esc(window.PedidosExt.estado.origen || 'copia guardada')}). Para capturar o cambiar un pedido, ábrelo en Pedidos.
      <button class="btn mini" type="button" id="btnAbrirPedidos" style="margin-left:8px">Abrir Pedidos</button>
      <button class="btn sec mini" type="button" id="btnLeerPedidos">Leer ahora</button></p></div>` : '';
    if (ext) {
      $('#btnAbrirPedidos').onclick = () => {
        try { if (window.top !== window && window.top.location.pathname === '/') { window.top.location.hash = '#/pedidos'; return; } } catch (_) {}
        window.open('https://centrocontrolpana.vercel.app/apps/pedidos/', '_blank', 'noopener');
      };
      $('#btnLeerPedidos').onclick = () => leerPedidosExt();
    }
    const lista = D.pedidosLista();
    $('#pdClaves').innerHTML = opcionesPedido();
    $('#pdClientes').innerHTML = D.clientes().map((c) => `<option value="${esc(c)}">`).join('');
    if (!$('#pdFecha').value) $('#pdFecha').value = D.sumarDias(D.hoyISO(), 1);
    pistaPedido();

    const porEstado = { pendiente: 0, vencido: 0, entregado: 0, cancelado: 0 };
    lista.forEach((p) => { porEstado[D.estadoPedido(p)]++; });
    const vivos = D.pedidosVivos();
    const bolsasVivas = vivos.reduce((a, p) => a + (Number(p.bolsas) || 0), 0);
    const hoyToca = D.pedidosQueCuentan().filter(tocaHoy);
    const suman = D.pedidosQueCuentan().length;
    $('#kpisPed').innerHTML =
      kpi('Pedidos pendientes', porEstado.pendiente) +
      kpi('Bolsas comprometidas', n0(bolsasVivas)) +
      kpi('Suman al sugerido', suman, suman ? 'alerta' : '') +
      kpi('Vencidos sin cerrar', porEstado.vencido, porEstado.vencido ? 'alerta' : 'bien');

    const av = [];
    if (porEstado.vencido) av.push(['warn',
      porEstado.vencido === 1 ? 'Hay un pedido vencido sin cerrar' : `${porEstado.vencido} pedidos vencidos sin cerrar`,
      'Ya pasó su fecha de entrega y dejaron de contar para el cálculo. Márcalos entregados o cancélalos para que no estorben.']);
    if (hoyToca.length) av.push(['', `${hoyToca.length} pedido${hoyToca.length === 1 ? '' : 's'} hay que producirlo${hoyToca.length === 1 ? '' : 's'} el ${D.fechaCorta(ui.fecha)}`,
      hoyToca.map((p) => `${p.clave} ${n0(p.bolsas)} b para ${p.cliente || 'sin cliente'} (${D.fechaCorta(p.fecha)})`).join(' · ')]);
    $('#avisosPed').innerHTML = av.map(([c, h, t]) => `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${esc(t)}</p></div>`).join('');

    $('#pedFiltros').innerHTML = [['vivos', 'Pendientes'], ['todos', 'Todos'], ['cerrados', 'Cerrados']]
      .map(([id, t]) => `<button class="btn ${ui.filtroPed === id ? '' : 'sec'} mini" type="button" data-fped="${id}">${t}</button>`).join('');

    /* El filtro de fecha se suma al de estado: vacío, se ve todo el listado. */
    $('#pedFecha').value = ui.pedFecha || '';
    $('#btnPedFechaNo').hidden = !ui.pedFecha;
    const visibles = lista.filter((p) => {
      if (ui.pedFecha && p.fecha !== ui.pedFecha) return false;
      const e = D.estadoPedido(p);
      if (ui.filtroPed === 'vivos') return e === 'pendiente' || e === 'vencido';
      if (ui.filtroPed === 'cerrados') return e === 'entregado' || e === 'cancelado';
      return true;
    });

    $('#theadPed').innerHTML = `<tr>
      <th class="l">Día entrega</th><th class="l">Cliente</th><th class="l">Producto</th>
      <th>Unidades</th><th>Bolsas</th><th>QQ</th><th class="l">Suma</th>
      <th class="l">Producir antes de</th><th class="l">Estado</th><th class="l"></th></tr>`;

    pintarResumenPed();
    $('#btnPedExcel').onclick = () => exportarPedidos(visibles);
    $('#btnPedExcel').disabled = !visibles.length;

    if (!visibles.length) {
      $('#tbodyPed').innerHTML = `<tr><td colspan="10" class="l dim" style="padding:18px">`
        + (lista.length ? 'No hay pedidos con ese filtro.' : 'Todavía no hay pedidos. Agrega el primero arriba.')
        + '</td></tr>';
      return;
    }

    $('#tbodyPed').innerHTML = visibles.map((p) => {
      const e = D.estadoPedido(p);
      const ficha = D.fichaPorClave(p.clave) || {};
      const qq = ficha.rend ? p.bolsas / ficha.rend : null;
      const ant = C.anticipacionDe(D.estado.params, p.clave);
      const limite = D.sumarDias(p.fecha, -ant);
      const et = ETIQ_PED[e === 'pendiente' && tocaHoy(p) ? 'hoy' : e];
      /* Una presentación sin clave del catálogo se captura igual, pero no hay
         nada que producir: se dice, para que no parezca que se perdió. */
      const sinCalc = !p.clave || !D.estado.params.prod[p.clave];
      const nombre = p.codigo || ficha.alias || p.clave;
      const destino = ficha.alias || p.clave;
      const pie = sinCalc ? 'no entra al cálculo'
        : (p.codigo && destino !== nombre ? destino : '');
      return `<tr class="${e === 'vencido' ? 'ojo' : ''}">
        <td class="l clave">${esc(D.fechaCorta(p.fecha))}</td>
        <td class="l">${esc(p.cliente || '—')}</td>
        <td class="l clave">${esc(nombre)}${pie ? `<span class="mini">${esc(pie)}</span>` : ''}</td>
        <td class="num ${p.pidio === 'uni' ? '' : 'dim'}"${p.pidio === 'uni' ? ' title="El cliente lo pidió en unidades"' : ''}>${
          p.unidades ? (p.pidio === 'uni' ? `<b>${n0(p.unidades)}</b>` : n0(p.unidades)) : ''}</td>
        <td><input class="inqq" style="width:90px" inputmode="numeric" data-pedb="${esc(p.id)}"
            value="${p.bolsas}" aria-label="Bolsas de ${esc(nombre)}"></td>
        <td class="num dim">${qq == null ? '' : n2(qq)}</td>
        <td class="l"><label class="sw" title="${sinCalc ? 'Esta clave no se produce acá' : 'Suma al sugerido de producción'}">
          <input type="checkbox" data-pedcta="${esc(p.id)}" ${p.cuenta ? 'checked' : ''}
            ${sinCalc ? 'disabled' : ''}></label></td>
        <td class="l dim">${esc(D.fechaCorta(limite))}${ant ? ` <span class="mini2">${ant} d antes</span>` : ''}</td>
        <td class="l"><span class="chip ${et.chip}">${esc(et.txt)}</span></td>
        <td class="l acc">
          ${e === 'pendiente' || e === 'vencido'
            ? `<button class="btn sec mini" type="button" data-pedent="${esc(p.id)}">Entregado</button>`
            : `<button class="btn sec mini" type="button" data-pedreab="${esc(p.id)}">Reabrir</button>`}
          <button class="btn sec mini" type="button" data-pedborrar="${esc(p.id)}" aria-label="Borrar">×</button></td>
      </tr>`;
    }).join('');
  }

  /**
   * Quién pidió esa clave ese día y cuánto. Es lo que se pregunta en cuanto
   * un número se ve raro: de dónde salieron esas bolsas. Va plegado, que la
   * tabla se mira para decidir y el detalle sólo cuando hace falta.
   */
  function quienPidio(f) {
    const por = f.de.slice().sort((a, b) => (Number(b.bolsas) || 0) - (Number(a.bolsas) || 0));
    const cel = (p) => {
      const e = D.estadoPedido(p);
      const et = ETIQ_PED[e] || ETIQ_PED.pendiente;
      return `<tr>
        <td class="l">${esc(p.cliente || 'sin cliente')}</td>
        <td class="num ${p.pidio === 'uni' ? '' : 'dim'}">${
          p.unidades ? (p.pidio === 'uni' ? `<b>${n0(p.unidades)}</b>` : n0(p.unidades)) : ''}</td>
        <td class="num"><b>${n0(Number(p.bolsas) || 0)}</b></td>
        <td class="num dim">${f.bxp ? n2(C.redondea((Number(p.bolsas) || 0) / f.bxp, 2)) : ''}</td>
        <td class="l">${p.cuenta ? '<span class="chip ped">SUMA</span>' : ''}</td>
        <td class="l"><span class="chip ${et.chip}">${esc(et.txt)}</span></td></tr>`;
    };
    return `<div style="padding:10px 14px 12px">
      <p class="dim" style="margin:0 0 8px;font-size:.84rem">
        ${por.length} ${por.length === 1 ? 'pedido' : 'pedidos'} de ${esc(f.cod)}${f.desc ? ` · ${esc(f.desc)}` : ''}
      </p>
      <table class="junta" style="font-size:.88rem">
        <thead><tr><th class="l">Cliente</th><th>Unidades</th><th>Bolsas</th>
          <th>Parrillas</th><th class="l">Sugerido</th><th class="l">Estado</th></tr></thead>
        <tbody>${por.map(cel).join('')}</tbody>
      </table></div>`;
  }

  /** El primer día de entrega que todavía tiene pedidos vivos, o mañana. */
  function diaResumenPed() {
    if (ui.pedResFecha) return ui.pedResFecha;
    const hoy = D.hoyISO();
    const f = D.pedidosLista()
      .filter((p) => { const e = D.estadoPedido(p); return e === 'pendiente' || e === 'vencido'; })
      .map((p) => p.fecha).filter((x) => x >= hoy).sort()[0];
    ui.pedResFecha = f || D.sumarDias(hoy, 1);
    return ui.pedResFecha;
  }

  /**
   * Lo pedido para un día, junto. La fila es la PRESENTACIÓN tal como la
   * compra el cliente, no la clave madre: 15PL1U y 15PL1 llevan línea aparte
   * aunque las dos se produzcan como 15PL1, y el 20CZ5 va por su cuenta
   * aunque salga del CZ3. Lo que acá se mira es qué hay que empacar y en
   * cuántas parrillas cabe, no qué hay que producir.
   */
  function pintarResumenPed() {
    const cont = $('#pedResumen');
    if (!cont) return;
    const fecha = diaResumenPed();
    $('#pedResFecha').value = fecha;

    const delDia = D.pedidosLista().filter((p) => p.fecha === fecha
      && !['entregado', 'cancelado'].includes(D.estadoPedido(p)));

    if (!delDia.length) {
      cont.innerHTML = `<p class="dim" style="margin:12px 2px 0;font-size:.9rem">`
        + `Sin pedidos pendientes para el ${esc(D.fechaCorta(fecha))}.</p>`;
      return;
    }

    const filas = new Map();
    delDia.forEach((p) => {
      /* La presentación manda. Un pedido capturado directo en bolsas, sin
         presentación, se agrupa por su clave y lo dice. */
      const cod = p.codigo || p.clave || '—';
      if (!filas.has(cod)) {
        const pres = p.codigo ? D.presentacionDe(p.codigo) : null;
        filas.set(cod, {
          cod, desc: pres ? pres.desc : '', bxp: pres ? Number(pres.bxp) || 0 : 0,
          sinPres: !pres, bolsas: 0, unidades: 0, de: [],
        });
      }
      const f = filas.get(cod);
      f.bolsas += Number(p.bolsas) || 0;
      f.unidades += Number(p.unidades) || 0;
      f.de.push(p);
    });

    const orden = [...filas.values()].sort((a, b) => b.bolsas - a.bolsas || a.cod.localeCompare(b.cod));
    orden.forEach((f) => {
      f.parr = f.bxp ? Math.floor(f.bolsas / f.bxp) : 0;
      f.sueltas = f.bxp ? f.bolsas - f.parr * f.bxp : f.bolsas;
    });
    const totB = orden.reduce((a, f) => a + f.bolsas, 0);
    const totU = orden.reduce((a, f) => a + f.unidades, 0);
    const totP = orden.reduce((a, f) => a + f.parr, 0);

    /* Sin los rótulos «parr» y «b»: con el título de la columna arriba
       sobran, y el número queda más cerca del de al lado para seguir la fila. */
    const parrilla = (f) => {
      if (!f.bxp) return '<span class="dim">—</span>';
      return `<b>${n0(f.parr)}</b>${f.sueltas ? ` + <b>${n0(f.sueltas)}</b>` : ''}`;
    };

    cont.innerHTML = `<div class="tablabox" style="margin-top:12px">
      <table class="resped junta">
        <thead><tr><th class="l">Clave</th><th>Unidades</th><th>Bolsas</th>
          <th>Parrillas + bolsa</th><th class="l" style="width:100%"></th></tr></thead>
        <tbody>${orden.map((f) => {
          const ab = ui.resAbierta === f.cod;
          return `<tr>
          <td class="l clave"><button type="button" class="verPed" data-ped="${esc(f.cod)}"
              style="background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
              ${esc(f.cod)} <span style="color:var(--muted);font-weight:400">${ab ? '▾' : '▸'}</span></button></td>
          <td class="num dim">${f.unidades ? n0(f.unidades) : ''}</td>
          <td class="num"><b>${n0(f.bolsas)}</b></td>
          <td class="num">${parrilla(f)}</td>
          <td class="l dim">${[f.sinPres ? 'capturado sin presentación' : '',
            f.de.some((p) => p.pidio === 'uni') ? 'pedido en unidades' : ''].filter(Boolean).join(' · ')}</td></tr>`
          + (ab ? `<tr class="detalle"><td colspan="5">${quienPidio(f)}</td></tr>` : '');
        }).join('')}</tbody>
        <tfoot><tr class="totales"><td class="l">TOTAL</td>
          <td class="num dim">${totU ? n0(totU) : ''}</td>
          <td class="num"><b>${n0(totB)}</b></td>
          <td class="num"><b>${n0(totP)}</b></td>
          <td></td></tr></tfoot>
      </table></div>
      <p class="dim" style="font-size:.85rem;margin:10px 2px 0">
        ${delDia.length} pedido${delDia.length === 1 ? '' : 's'} para el
        ${esc(D.fechaCorta(fecha))} · ${orden.length} ${orden.length === 1 ? 'clave' : 'claves'}.
        Las bolsas por parrilla de cada clave salen del catálogo de presentaciones, en Parámetros.
      </p>`;
  }

  // ================= CALCULADORA =================
  /* Una calculadora de las de toda la vida, a mano en las pestañas donde se
     captura. No toca nada del app: es para sacar una cuenta y escribirla. */
  const TABS_CALC = ['prod', 'inv', 'ped', 'bolsa'];
  const maq = { acc: null, op: null, actual: '0', recien: false };

  const calcNum = (s) => Number(String(s).replace(',', '.')) || 0;
  const calcMuestra = (v) => {
    if (!isFinite(v)) return 'error';
    const r = Math.round(v * 1e10) / 1e10;
    return Number.isInteger(r) ? r.toLocaleString('es-GT')
      : r.toLocaleString('es-GT', { maximumFractionDigits: 6 });
  };

  function calcPintar() {
    const SIG = { '+': '+', '-': '−', '*': '×', '/': '÷' };
    $('#calcValor').textContent = maq.error ? 'error'
      : (maq.actual === '0' || /[.]$/.test(maq.actual)
        ? maq.actual : calcMuestra(calcNum(maq.actual)));
    $('#calcCuenta').textContent = maq.op
      ? `${calcMuestra(maq.acc)} ${SIG[maq.op]}` : '';
  }

  function calcOpera(a, op, b) {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? NaN : a / b;
    return b;
  }

  function calcTecla(k) {
    /* Tras un error no se sigue sumando sobre basura: la primera tecla que se
       toque arranca de cero, como en cualquier calculadora. */
    if (maq.error) {
      maq.error = false; maq.acc = null; maq.op = null; maq.actual = '0'; maq.recien = false;
      if (k === 'C' || k === 'back' || k === '=') { calcPintar(); return; }
    }
    if (/^[0-9]$/.test(k)) {
      maq.actual = maq.actual === '0' || maq.recien ? k : maq.actual + k;
      maq.recien = false;
    } else if (k === '.') {
      if (maq.recien) { maq.actual = '0.'; maq.recien = false; }
      else if (!maq.actual.includes('.')) maq.actual += '.';
    } else if (k === 'C') {
      maq.acc = null; maq.op = null; maq.actual = '0'; maq.recien = false; maq.error = false;
    } else if (k === 'back') {
      if (maq.recien) { maq.actual = '0'; maq.recien = false; }
      else maq.actual = maq.actual.length > 1 ? maq.actual.slice(0, -1) : '0';
    } else if (k === '%') {
      /* Como las calculadoras de mano: el porcentaje se toma del acumulado
         si hay una operación en curso, y si no, del número tal cual. */
      const n = calcNum(maq.actual);
      maq.actual = String(maq.op != null ? (maq.acc * n) / 100 : n / 100);
      maq.recien = true;
    } else if (['+', '-', '*', '/'].includes(k)) {
      const n = calcNum(maq.actual);
      const r = maq.op != null && !maq.recien ? calcOpera(maq.acc, maq.op, n) : n;
      if (!isFinite(r)) { maq.error = true; maq.acc = null; maq.op = null; calcPintar(); return; }
      maq.acc = r; maq.op = k; maq.recien = true;
      maq.actual = String(r);
    } else if (k === '=') {
      if (maq.op != null) {
        const r = calcOpera(maq.acc, maq.op, calcNum(maq.actual));
        maq.acc = null; maq.op = null; maq.recien = true;
        if (!isFinite(r)) { maq.error = true; calcPintar(); return; }
        maq.actual = String(r);
      }
    }
    calcPintar();
  }

  async function calcCopiar() {
    const txt = String(calcMuestra(calcNum(maq.actual))).replace(/[^0-9.,-]/g, '');
    try { await navigator.clipboard.writeText(txt); aviso(`Copiado: ${txt}`); }
    catch (_) { aviso('Este equipo no deja copiar solo; el número está a la vista.', 'warn'); }
  }

  function calcAbrir() {
    $('#calc').style.display = 'grid';
    calcPintar();
  }
  const calcCerrar = () => { $('#calc').style.display = 'none'; };
  const calcAbierta = () => $('#calc').style.display === 'grid';

  // ================= TRASLADOS A ZONA 2 =================
  /**
   * El papel de la mañana: qué baja de Zona 18 a Zona 2 y en qué camión. Va en
   * una ventana aparte, como el resumen, porque se arma una vez al día y se
   * manda; tenerlo siempre abierto en Producción sólo alargaría la pestaña.
   */
  function abrirTraslado(fecha) {
    const T = window.Traslado;
    const m = document.createElement('div');
    m.className = 'lector resumen';
    m.innerHTML = `<div class="lcaja" style="max-width:1000px">
      <div class="lbar">
        <h3>Traslados a Zona 2</h3>
        <span class="dim" id="trFecha"></span>
        <button class="btn sec mini" type="button" id="trCerrar" style="margin-left:auto">Cerrar</button>
      </div>
      <div class="lcuerpo rescuerpo">
        <div class="card rescard">
          <div class="fila" style="align-items:center">
            <button class="btn mini" type="button" id="trImg">Compartir imagen</button>
            <span class="dim" style="font-size:.84rem" id="trNota"></span>
          </div>
        </div>
        <div id="trVista"></div>
      </div>
    </div>`;
    document.body.appendChild(m);
    document.body.style.overflow = 'hidden';
    const q = (s) => m.querySelector(s);
    const cerrar = () => { document.body.style.overflow = ''; m.remove(); };

    function pintar() {
      const p = T.plan(fecha);
      q('#trFecha').textContent = D.fechaCorta(fecha);
      q('#trNota').innerHTML = p.sinCamiones
        ? 'No hay camiones puestos para este día en Parámetros.'
        : `<b>${n0(p.pedido)}</b> parrillas hacen falta · caben <b>${n0(p.capacidad)}</b> `
          + `en ${p.camiones.length} ${p.camiones.length === 1 ? 'camión' : 'camiones'}`
          + (p.sobraParrillas ? ` · quedan <b>${n0(p.sobraParrillas)}</b> para Zona 18` : ' · entra todo');

      const avisos = [];
      if (p.sinUxp.length) avisos.push(['warn', 'Faltan unidades por parrilla',
        `${p.sinUxp.join(', ')} no tiene${p.sinUxp.length === 1 ? '' : 'n'} cuántas unidades sin `
        + 'empacar lleva una parrilla, así que no se pueden pasar a camión. Se pone en Parámetros.']);
      if (!p.lista.length) avisos.push(['', 'Hoy no hay que bajar nada',
        'El conteo de anoche cubre la venta de hoy en todas las claves que viajan.']);

      q('#trVista').innerHTML = avisos.map(([c, h, t]) =>
        `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${esc(t)}</p></div>`).join('')
        + (p.lista.length ? `<div class="card" style="margin-bottom:14px;padding:0;overflow:hidden">
          <div style="padding:12px 16px"><h3 style="margin:0 0 3px;font-size:.95rem">Lo que falta</h3>
            <p class="sub" style="margin:0">El conteo de anoche contra la venta de hoy. El orden es
              el de urgencia: primero el que se vacía antes.</p></div>
          <div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0">
          <table><thead><tr><th class="l">Clave</th><th>Conteo</th><th>Venta hoy</th>
            <th>Faltan bolsas</th><th>Unidades</th><th class="l">Cómo llena la parrilla</th>
            <th>Parrillas</th><th class="l">Por qué</th></tr></thead>
          <tbody>${p.lista.map((f) => `<tr>
            <td class="l clave">${esc(f.alias)}</td>
            <td class="num dim">${n0(f.conteo)}</td>
            <td class="num dim">${n0(f.venta)}</td>
            <td class="num">${n0(f.bolsas)}</td>
            <td class="num dim">${n0(f.unidades)}</td>
            <td class="l dim">${f.porParrilla
              ? (f.empacado
                ? `empacado · ${n0(f.bxp)} bolsas = ${n0(f.porParrilla)} uni`
                : `suelto · ${n0(f.porParrilla)} uni`)
              : 'falta el dato'}</td>
            <td class="num"><b>${f.parrillas ? n0(f.parrillas) : '—'}</b></td>
            <td class="l dim">${esc(f.motivo)}</td></tr>`).join('')}</tbody>
          </table></div></div>` : '')
        + (p.camiones.length ? `<div class="card" style="margin-bottom:14px;padding:0;overflow:hidden">
          <div style="padding:12px 16px"><h3 style="margin:0 0 3px;font-size:.95rem">La carga</h3>
            <p class="sub" style="margin:0">Los camiones del día, en el orden en que salen.</p></div>
          <div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0">
          <table><thead><tr><th class="l">Camión</th><th>Capacidad</th><th>Cargado</th>
            <th class="l">Qué lleva</th></tr></thead>
          <tbody>${p.camiones.map((c) => `<tr>
            <td class="l clave">${esc(c.id)}${c.resta
              ? `<span class="mini">${n0(c.total)} − ${n0(c.resta)} de arrastre</span>` : ''}</td>
            <td class="num dim">${n0(c.capacidad)}</td>
            <td class="num"><b>${n0(c.usado)}</b></td>
            <td class="l">${c.carga.length
              ? c.carga.map((x) => `<span class="chip ${x.partida ? 'vida' : 'ok'}">`
                + `${esc(x.alias)} ${n0(x.parrillas)}</span>`).join(' ')
              : '<span class="dim">vacío</span>'}</td></tr>`).join('')}</tbody>
          ${p.sobra.length ? `<tfoot><tr class="totales">
            <td class="l">QUEDA PARA ZONA 18</td><td></td>
            <td class="num"><b>${n0(p.sobraParrillas)}</b></td>
            <td class="l">${p.sobra.map((x) => `<span class="chip falta">`
              + `${esc(x.alias)} ${n0(x.parrillas)}</span>`).join(' ')}</td></tr></tfoot>` : ''}
          </table></div></div>` : '');
    }

    pintar();
    q('#trCerrar').onclick = cerrar;
    m.addEventListener('click', (e) => { if (e.target === m) cerrar(); });
    q('#trImg').onclick = async () => {
      try {
        const R = window.Resumen;
        const { cv, nombre, plan: p } = T.imagen(fecha);
        if (!p.lista.length) { aviso('Hoy no hay nada que bajar.', 'warn'); return; }
        const res = await R.compartir(await R.aBlob(cv), nombre, 'Traslados a Zona 2');
        aviso(res === 'compartido' ? 'Traslados compartidos.'
          : (res === 'cancelado' ? 'Cancelado.' : `Traslados ${res}.`));
      } catch (err) { aviso('No se pudo armar la imagen: ' + err.message, 'err'); }
    };
  }

  // ================= IMPRESIÓN BOLSA =================
  /* La fecha de esta pestaña sigue a la de Producción: es la misma jornada.
     Se puede mover aparte para revisar un día viejo sin perder el de trabajo. */
  function pintarBolsa() {
    const B = window.Bolsa;
    const fecha = ui.fechaBolsa || ui.fecha;
    ui.fechaBolsa = fecha;
    const b = D.estado.bolsa[fecha] || {};
    $('#inFechaBolsa').value = fecha;
    $('#inMu1').value = b.mu1 || '';

    const fs = B.enTotal(B.calcular(fecha));
    const t = B.totales(fs);
    /* El día cuya producción lleva la hoja. El sábado es el domingo estimado,
       y las columnas tienen que decir domingo, no sábado. */
    const fProd = B.fechaProd(fecha);
    const d0 = D.fechaCorta(fProd);
    const d1 = D.fechaCorta(B.fechaPrevia(fecha));
    const dSig = D.fechaCorta(D.sumarDias(fProd, 1));

    const mDia = B.margenDelDia(fecha);
    const M = D.estado.params.bolsaMargen || {};
    const estimado = fProd !== fecha;
    $('#inMargenDia').value = mDia === null ? '' : mDia;
    $('#margenPista').textContent = mDia === null
      ? `vacío = lo parametrizado (${n2(Number(estimado ? M.est : M.def) || 0)}% general)`
      : 'pisa el de todas las claves';

    /* Dos pisos de encabezado: arriba el día y abajo su mañana y su tarde,
       como en la hoja de papel. Las columnas de empaque llevan la fecha de la
       tanda que esa bolsa va a empacar, que no es la de la producción: lo de
       la mañana se empaca esa tarde y lo de la tarde, a la mañana siguiente. */
    $('#theadBolsa').innerHTML = `<tr class="grupo">
        <th rowspan="2" class="l">P PROD</th><th rowspan="2" class="l">CLAVE</th>
        <th rowspan="2">RENDIM<br><span class="mini2">bolsas/QQ</span></th>
        <th colspan="2" class="bloque">${esc(d1.toUpperCase())}</th>
        <th colspan="2" class="bloque">${esc(d0.toUpperCase())}${estimado ? '<br><span class="mini2">estimado</span>' : ''}</th>
        <th rowspan="2">PROD<br>AM</th><th rowspan="2">PROD<br>PM</th>
        <th rowspan="2">OH<br><span class="mini2">ya impreso</span></th>
        <th rowspan="2">EMPAQUE<br>${esc(d0.toUpperCase())} PM</th>
        <th rowspan="2">EMPAQUE<br>${esc(dSig.toUpperCase())} AM</th>
        <th rowspan="2">MARGEN<br><span class="mini2">%</span></th>
        <th rowspan="2">A<br>IMPRIMIR</th></tr>
      <tr><th>QQ AM</th><th>QQ PM</th><th>QQ AM</th><th>QQ PM</th></tr>`;

    const cel = (v) => `<td class="num dim">${v ? n2(v) : ''}</td>`;
    const vacio = '<td></td>';
    $('#tbodyBolsa').innerHTML = fs.map((f) => {
      const calc = f.tipo === 'planta' || f.tipo === 'union';
      const cls = [f.tipo === 'union' ? 'suma' : (calc ? '' : 'aparte'),
        f.final ? '' : 'nocuenta'].filter(Boolean).join(' ');
      const pie = f.nota ? f.nota : (f.final ? '' : 'el total va en la fila de abajo');
      return `<tr${cls ? ` class="${cls}"` : ''}>
        <td class="num dim">${esc(f.pprod)}</td>
        <td class="l clave">${esc(f.nombre)}${pie ? `<span class="mini">${esc(pie)}</span>` : ''}</td>
        <td class="num dim">${f.rend ? n0(f.rend) : ''}</td>
        ${calc ? cel(f.qq[1].AM) + cel(f.qq[1].PM) + cel(f.qq[0].AM) + cel(f.qq[0].PM)
               : vacio + vacio + vacio + vacio}
        <td class="num${f.final ? '' : ' dim'}">${f.prodAM ? n0(f.prodAM) : ''}</td>
        <td class="num${f.final ? '' : ' dim'}">${f.prodPM ? n0(f.prodPM) : ''}</td>
        <td>${f.final && f.tipo !== 'manual'
          ? `<input class="inqq" inputmode="decimal" enterkeyhint="next"
              data-bcampo="oh" data-bid="${esc(f.id)}" value="${f.oh || ''}"
              aria-label="OH de ${esc(f.nombre)}">`
          : ''}</td>
        <td class="num bolsas">${f.empAM ? n0(f.empAM) : ''}</td>
        <td class="num bolsas">${f.empPM ? n0(f.empPM) : ''}</td>
        <td class="num dim">${f.final && B.llevaMargen(f) && f.margen && (f.prodAM || f.prodPM)
          ? `${n2(f.margen)}%` : ''}</td>
        <td>${f.manual
          ? `<input class="inqq${f.auto ? ' auto' : ''}" inputmode="decimal" enterkeyhint="next"
              data-bcampo="manual" data-bid="${esc(f.id)}"
              value="${f.auto ? '' : (f.total || '')}"
              placeholder="${f.fijo ? n0(f.fijo) : ''}"
              aria-label="A imprimir de ${esc(f.nombre)}">`
          : `<b class="num">${f.total ? n0(f.total) : ''}</b>`}</td>
      </tr>`;
    }).join('');

    /* Sin fila de totales: los mismos números están en las tarjetas de arriba
       y abajo de la tabla sólo estorban a la hora de leer las claves. */
    $('#tfootBolsa').innerHTML = '';

    $('#kpisBolsa').innerHTML =
      kpi('Bolsas a imprimir', n0(t.total)) +
      kpi(`Empaque ${d0} PM`, n0(t.empAM)) +
      kpi(`Empaque ${dSig} AM`, n0(t.empPM)) +
      kpi('Claves con bolsa', fs.filter((f) => f.cuenta && f.total > 0).length);

    const av = [];
    const conCalc = fs.filter((f) => f.tipo === 'planta' || f.tipo === 'union');
    const sinQQ = conCalc.filter((f) => !f.qqAM && !f.qqPM).length;
    if (conCalc.length && sinQQ === conCalc.length) {
      av.push(['warn', 'Todavía no hay reparto de esos días',
        'Los quintales salen de la pestaña Producción, del día a producir o del anterior según '
        + 'lo que tenga puesto cada clave. Reparte ahí y esta tabla se llena sola.']);
    }
    /* El sábado la hoja lleva encima el domingo estimado. Hay que decirlo: son
       quintales que todavía no existen, y de qué domingos salieron. */
    const dom = B.promDomingos(D.estado.params, fecha);
    if (dom) {
      const planta = (D.PLANTAS.find((x) => x.id === dom.planta) || {}).nombre || dom.planta;
      const qqDom = Object.values(dom.qq).reduce((a, f) =>
        a + Object.values(f).reduce((x, v) => x + v, 0), 0);
      av.push(dom.dias.length
        ? ['', `Esta hoja lleva el domingo de ${planta} sumado encima`,
          `Son ${n2(C.redondea(qqDom, 2))} QQ estimados, el promedio de `
          + `${dom.dias.length} domingo${dom.dias.length > 1 ? 's' : ''}: `
          + `${dom.dias.map((f) => D.fechaCorta(f)).join(' · ')}. `
          + 'La bolsa del domingo se manda a imprimir hoy, y esa producción todavía no existe. '
          + 'Se apaga o se cambian los domingos en Parámetros → Impresión de bolsa.']
        : ['warn', `No hay domingos capturados de ${planta}`,
          'La hoja del sábado debería llevar el domingo estimado encima, pero no hay ningún '
          + 'domingo con producción de esa planta para sacar el promedio.']);
    }

    const fuera = B.ignorados(fecha);
    if (fuera.length) {
      av.push(['warn', fuera.length === 1
        ? 'Hay producción del día que no está entrando en la hoja'
        : `Hay ${fuera.length} producciones del día que no están entrando en la hoja`,
        fuera.slice(0, 8).map((x) => `${x.nombre} ${n2(x.qq)} QQ en ${x.turno}`).join(' · ')
        + (fuera.length > 8 ? ` y ${fuera.length - 8} más` : '')
        + '. Ese turno está en «—». Se prende en Parámetros → Impresión de bolsa, '
        + 'en «De dónde salen los quintales».']);
    }
    av.push(['', `Lo de la mañana se empaca el ${d0} por la tarde; lo de la tarde, el ${dSig} por la mañana`,
      'Por eso las dos columnas de empaque llevan fecha: son dos tandas distintas y las dos se '
      + `imprimen hoy. A IMPRIMIR = producción × (1 + margen) − OH, redondeado a la decena de `
      + 'arriba, y el OH sale primero contra la tanda de la tarde. Cada clave dice, turno por '
      + 'turno, si sus quintales cuentan para PROD AM o para PROD PM, en Parámetros → '
      + 'Impresión de bolsa.']);
    $('#avisosBolsa').innerHTML = av.map(([c, h, p]) =>
      `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${esc(p)}</p></div>`).join('');
  }

  // ================= CÁLCULOS SECUNDARIOS =================
  let editando = null;   // tabla de Cálculos con la edición de productos abierta
  function pintarSecundarios() {
    const S = window.Secundarios;
    const datos = S.leer();
    const partes = [];

    /* El S11T es lo primero que se mira al abrir: si quedó poco, hay que
       decidir ya si se tuesta más, y para eso hace falta saber cuánto S11 se
       hizo anoche. */
    const a11 = S.alertaS11T(ui.fecha);
    const av = [];
    if (a11.hay && a11.poco) {
      av.push(['warn', `Queda poco S11T: ${n2(a11.parrillas)} ${a11.parrillas === 1 ? 'parrilla' : 'parrillas'}`,
        `El conteo de la tarde del <b>${esc(D.fechaCorta(a11.fecha))}</b> dejó `
        + `<b>${n2(a11.parrillas)} ${a11.parrillas === 1 ? 'parrilla' : 'parrillas'}</b> de S11T, que son `
        + `<b>${n0(a11.bolsas)} bolsas</b>. `
        + (a11.qq
          ? `Ese día se produjeron <b>${n0(a11.prodBolsas)} bolsas de S11</b> (${n2(a11.qq)} QQ), `
            + 'que es de donde sale el tostado.'
          : 'Ese día no se produjo S11, así que no hay de dónde tostar más.')]);
    } else if (!a11.hay) {
      av.push(['', `No hay conteo de S11T del ${D.fechaCorta(a11.fecha)}`,
        'El S11T sólo queda guardado cuando el INV PM se lee de la foto o se importa del Excel; '
        + 'escrito a mano en Inventario no se conserva, porque no es una clave del catálogo sino '
        + 'una parte del cálculo de S11. Se puede escribir a mano en la fila de Especiales y dulces.']);
    }
    $('#avisosSec').innerHTML = av.map(([c, h, t]) =>
      `<div class="aviso ${c}"><h4>${esc(h)}</h4><p>${t}</p></div>`).join('');

    S.TABLAS.forEach((t0) => {
      const t = S.resolver(t0, datos, ui.fecha);
      const th = t.cols.map((c) => `<th class="${c.ancho || ''}">${esc(c.t)}</th>`).join('');
      const tb = t.filas.map((f) => `<tr>${t.cols.map((c) => {
        if (c.k === 'clave') {
          const pie = f.espejo ? 'viene de arriba'
            : (f.auto ? `del conteo del ${D.fechaCorta(S.lecturaS11T(ui.fecha).fecha)} · ${f.por} por parrilla`
              : (t.editable ? `${n2(f.por)} por parrilla` : ''));
          return `<td class="l clave">${esc(f.etiqueta || f.clave)}${pie ? `<span class="mini">${esc(pie)}</span>` : ''}</td>`;
        }
        if (c.entra) {
          /* La casilla que viene de la lectura va en gris, como pista: se ve
             de dónde salió y escribir encima la corrige. */
          const auto = f.auto === c.k && f.autoVal != null;
          const propio = String(S.valor(datos, t.id, f.id, c.k) ?? '').trim();
          return `<td><input class="inqq${f.espejo ? ' espejo' : ''}${auto && !propio ? ' auto' : ''}"
            inputmode="decimal" enterkeyhint="next"
            data-st="${t.id}" data-sf="${esc(f.id)}" data-sc="${c.k}"
            value="${esc(auto && !propio ? '' : f.v[c.k])}"
            placeholder="${auto ? esc(f.autoVal) : ''}"
            aria-label="${esc(c.t)} de ${esc(f.clave)}"></td>`;
        }
        const v = f.calc[c.k];
        return `<td class="num ${c.fuerte ? '' : 'dim'}">${v ? (c.fuerte ? `<b>${n2(v)}</b>` : n2(v)) : ''}</td>`;
      }).join('')}${editando === t.id ? `<td style="white-space:nowrap">
          <button class="btn sec mini" data-secfila="${t.id}" data-f="${esc(f.id)}" data-paso="-1" title="Subir" aria-label="Subir ${esc(f.clave)}">▲</button>
          <button class="btn sec mini" data-secfila="${t.id}" data-f="${esc(f.id)}" data-paso="1" title="Bajar" aria-label="Bajar ${esc(f.clave)}">▼</button>
          <button class="btn sec mini" data-secquitar="${t.id}" data-f="${esc(f.id)}" title="Quitar" aria-label="Quitar ${esc(f.clave)}">Quitar</button></td>` : ''}</tr>`).join('');
      const pies = t.pies.map((p) => `<tr><td class="l">${esc(p.t)}</td>
        ${t.cols.slice(1, -1).map(() => '<td></td>').join('')}
        <td class="num"><b>${n2(p.valor)}</b></td>${editando === t.id ? '<td></td>' : ''}</tr>`).join('');
      const thEd = editando === t.id ? '<th></th>' : '';
      const claves = [...new Set(D.productos().map((p) => p.clave).concat(window.RZRend ? window.RZRend.filas().filter((f) => !f.cliente).map((f) => f.clave) : []))].sort();
      const extra = editando === t.id ? `<div class="fila" style="padding:10px 16px;gap:8px;flex-wrap:wrap;border-top:1px solid var(--line)">
          <input id="secNClave" list="secDlClaves" placeholder="Clave" style="width:110px" aria-label="Clave a agregar">
          <datalist id="secDlClaves">${claves.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          <input id="secNPor" inputmode="decimal" placeholder="Por parrilla" style="width:110px" aria-label="Unidades por parrilla">
          <input id="secNEtq" placeholder="Nombre a mostrar (opcional)" style="width:200px" aria-label="Nombre a mostrar">
          <button class="btn" data-secagregar="${t.id}">Agregar</button>
          <button class="btn sec" data-secinicial="${t.id}">Volver a los productos iniciales</button>
          <span class="mini">Si dejas «Por parrilla» vacío se usa la tabla madre de Rendimientos y capacidades.</span></div>` : '';
      const acciones = (t.editable ? `<button class="btn sec mini" data-secedit="${t.id}">${editando === t.id ? 'Listo' : 'Productos'}</button>` : '');
      partes.push(tarjetaSec(t.nombre, t.nota,
        `<table><thead><tr>${th}${thEd}</tr></thead><tbody>${tb}</tbody>
         <tfoot>${pies}</tfoot></table>`, extra, t.id, acciones));
    });

    // --- BELCA ---
    const belca = S.calcBelca(datos.belca || {});
    const filasB = belca.map((f) => `<tr>
      <td class="l clave">${esc(f.clave)}<span class="mini">${f.cliente} por parrilla al cliente · ${f.bodega} en bodega</span></td>
      <td><input class="inqq" inputmode="decimal" enterkeyhint="next" data-sb="${f.id}" data-sc="parr"
        value="${esc((datos.belca || {})[f.id] ? ((datos.belca[f.id] || {}).parr ?? '') : '')}" aria-label="Parrillas listas ${esc(f.clave)}"></td>
      <td><input class="inqq" inputmode="decimal" enterkeyhint="next" data-sb="${f.id}" data-sc="bolsas"
        value="${esc((datos.belca || {})[f.id] ? ((datos.belca[f.id] || {}).bolsas ?? '') : '')}" aria-label="Bolsas sueltas ${esc(f.clave)}"></td>
      <td class="num dim">${f.listo ? n2(f.listo) : ''}</td>
      <td><input class="inqq" inputmode="decimal" enterkeyhint="next" data-sb="${f.id}" data-sc="oc"
        value="${esc((datos.belca || {})[f.id] ? ((datos.belca[f.id] || {}).oc ?? '') : '')}" aria-label="Pedido ${esc(f.clave)}"></td>
      <td class="num">${f.oc ? `<b>${n2(f.pedParr)}</b>${f.pedSueltas ? ` + <b>${n2(f.pedSueltas)}</b>` : ''}` : ''}
        ${f.oc ? `<span class="mini">${n2(f.pedParrTot)} parrillas</span>` : ''}</td>
      <td class="num ${f.falta ? 'neg' : ''}"><b>${f.falta ? n2(f.falta) : '—'}</b></td>
      <td class="num dim">${f.falta ? `${n2(f.parrFalta)} + ${n2(f.sueltasFalta)}` : ''}</td>
      <td class="num"><b>${f.pedir ? n2(f.pedir) : '—'}</b></td></tr>`).join('');
    const belcaCard = tarjetaSec('BELCA', 'Lo preparado se cuenta en parrillas del cliente; lo que falta se'
      + ' convierte a parrillas de bodega, que son las que hay que bajar.',
      `<table><thead><tr>
        <th class="l">Clave</th>${th2('Parrillas', 'listas')}${th2('Bolsas', 'sueltas')}
        ${th2('Preparado', 'bolsas')}${th2('Pedido', 'bolsas')}${th2('Pedido', 'parr + bolsas')}
        ${th2('Falta', 'bolsas')}${th2('Falta', 'parr + sueltas')}${th2('Bajar', 'parrillas')}
      </tr></thead><tbody>${filasB}</tbody>
      <tfoot><tr class="totales"><td class="l">TOTAL PARRILLAS</td>
        <td></td><td></td><td></td><td></td>
        <td class="num"><b>${n2(belca.reduce((a, f) => a + (f.oc ? f.pedParrTot : 0), 0))}</b></td>
        <td></td><td></td><td></td></tr></tfoot></table>`);

    /* El orden de las tarjetas es el de la jornada, no el del código: el CZ3 /
       CZ5 ya salió arriba pegado al conteo, y el PL1 cierra. */
    const porId = Object.fromEntries(partes.map((h, i) => [S.TABLAS[i].id, h]));
    /* BELCA se mudó a la app Pedidos (pestaña Preparación). */
    void belcaCard;
    porId.hd2 = tarjetaHd2();
    $('#secCont').innerHTML = S.orden().filter((id) => !S.oculta(id)).map((id) => porId[id]).filter(Boolean).join('');
    const cz5 = $('#cardCz5'); if (cz5) cz5.hidden = S.oculta('cz5');
    pintarTarjetasSec();
    pintarCz5();
  }

  /* ---------- Panel «Tarjetas»: cuáles se ven (viaja a la tablet con los parámetros) ---------- */
  function pintarTarjetasSec() {
    const box = $('#secTarjPanel'); if (!box) return;
    const S = window.Secundarios;
    box.hidden = !ui.secTarj;
    if (!ui.secTarj) return;
    box.innerHTML = `<p class="sub" style="margin:10px 0 6px">Marca las tarjetas que quieres ver. Se guarda en los parámetros y se sincroniza con la tablet.</p>
      <div class="fila" style="gap:14px;flex-wrap:wrap">${S.TARJETAS.map((t) => `<label class="dim" style="display:flex;gap:6px;align-items:center">
        <input type="checkbox" data-sectarj="${t.id}"${S.oculta(t.id) ? '' : ' checked'}> ${esc(t.nombre)}</label>`).join('')}</div>`;
  }

  /* ---------- Tarjeta 5HD2 ---------- */
  function tarjetaHd2() {
    const H = window.Hd2; if (!H) return '';
    const fecha = ui.hd2Fecha || D.hoyISO();
    const R = H.calcular(fecha, () => { if ($('#pSec') && !$('#pSec').hidden) sinMoverse(pintarSecundarios); });
    const u = R.u, d = R.d;
    const bol = (n) => (n ? n0(n) : '—');
    const parr = (n) => (n ? `${n2(Math.round(n / u * 10) / 10)} parr` : '');
    const inp = (k, lbl, ph, w = 70) => `<input class="inqq${ph != null && (d[k] == null || d[k] === '') ? ' auto' : ''}" inputmode="decimal" enterkeyhint="next" style="width:${w}px"
      data-h2="${k}" value="${esc(d[k] ?? '')}" placeholder="${ph == null ? '' : esc(ph)}" aria-label="${esc(lbl)}">`;
    const fuente = (k, lbl) => {
      const f = R.F[k], escrito = !(d[k] == null || d[k] === '');
      return `<tr><td class="l clave">− ${esc(lbl)}<span class="mini">${escrito ? 'escrito a mano' : esc(f.de)}</span></td>
        <td>${inp(k, lbl, f.v == null ? '' : Math.round(f.v))}</td><td class="num dim">${parr(R[k])}</td></tr>`;
    };
    const finde = R.w === 0 || R.w === 6;
    const lj = R.lj, vie = R.vie;
    const resLJ = lj ? `<b>${lj.bolsas ? n0(lj.bolsas) : '0'}</b> bolsas<span class="mini">${n0(R.teoP)} − ${n0(R.meta)} = ${n0(lj.x)} → ${n0(lj.r)} parr</span>` : '<span class="dim">—</span>';
    let resV = '<span class="dim">—</span>', detV = '';
    if (vie) {
      if (vie.x != null) resV = `<b>${vie.bolsas ? n0(vie.bolsas) : '0'}</b> bolsas<span class="mini">${n0(R.teoP)} − ${vie.dias.map((x) => n0(x.parr)).join(' − ')} = ${n0(vie.x)} → ${n0(vie.r)} parr</span>`;
      else resV = `<span class="dim">${vie.cargando ? 'calculando…' : 'falta la venta promedio'}</span>`;
      detV = `<div class="tablabox" style="margin:0 16px 12px"><table>
        <thead><tr><th class="l">Venta promedio (viernes)</th><th>Bolsas</th><th>Parrillas</th></tr></thead>
        <tbody>${vie.dias.map((x) => `<tr><td class="l clave">${esc(x.nombre)}<span class="mini">${esc(D.fechaCorta(x.fecha))} · ${x.escrito ? 'escrito a mano' : x.auto ? `prom. ${x.auto.n} semanas, rutas + CEDI` : (vie.cargando ? 'calculando…' : 'sin historial')}</span></td>
          <td>${inp('v' + x.k, 'Venta ' + x.nombre, x.auto && x.auto.prom != null ? Math.round(x.auto.prom) : '')}</td>
          <td class="num"><b>${x.parr == null ? '—' : n0(x.parr)}</b></td></tr>`).join('')}</tbody></table>
        ${vie.error ? `<p class="dim" style="margin:6px 10px">${esc(vie.error)}</p>` : ''}</div>`;
    }
    const usar = !finde && R.hayDatos && R.imprimir > 0
      ? `<button class="btn mini" data-h2usar="${R.imprimir}" title="Poner ${R.imprimir} bolsas en la fila 5HD2 de Impresión de bolsa">Pasar a Impresión de bolsa (${esc(D.fechaCorta(ui.fecha))})</button>` : '';
    const cuerpo = `<div style="padding:10px 16px 0" class="fila">
        <label class="dim">Día del cálculo <input type="date" class="inqq" style="width:150px" data-h2f="1" value="${esc(fecha)}" aria-label="Día del cálculo de 5HD2"></label>
        <span class="dim">${esc(R.dia)} · ${n0(u)} bolsas por parrilla</span></div>
      ${finde ? `<div class="aviso" style="margin:10px 16px 0"><h4>${esc(R.dia[0].toUpperCase() + R.dia.slice(1))}: no se imprime esta bolsa</h4><p>El 5HD2 se fecha de lunes a viernes.</p></div>` : ''}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;padding:12px 16px">
        <div class="tablabox"><table><thead><tr><th class="l">Inventario</th><th>Parr</th><th>Bolsas</th><th>Total</th></tr></thead><tbody>
          <tr><td class="l clave">Cierre</td><td>${inp('cierreP', 'Cierre parrillas', null, 58)}</td><td>${inp('cierreB', 'Cierre bolsas sueltas', null, 58)}</td><td class="num dim">${bol(R.cierre)}</td></tr>
          <tr><td class="l clave">Emp PM</td><td>${inp('empP', 'Emp PM parrillas', null, 58)}</td><td>${inp('empB', 'Emp PM bolsas sueltas', null, 58)}</td><td class="num dim">${bol(R.emp)}</td></tr>
        </tbody><tfoot><tr class="totales"><td class="l">TOTAL (OH)</td><td></td><td></td><td class="num"><b>${bol(R.oh)}</b></td></tr></tfoot></table></div>
        <div class="tablabox"><table><thead><tr><th class="l">Salidas</th><th>Bolsas</th><th></th></tr></thead><tbody>
          <tr><td class="l clave">OH</td><td class="num"><b>${bol(R.oh)}</b></td><td class="num dim">${parr(R.oh)}</td></tr>
          ${fuente('am', 'Rutas AM')}${fuente('cedi', 'CEDI')}${fuente('pm', 'Rutas PM')}
        </tbody></table></div>
        <div class="tablabox"><table><thead><tr><th class="l">Resultado</th><th></th></tr></thead><tbody>
          <tr class="totales"><td class="l clave">Teórico cierre<span class="mini">OH − rutas AM − CEDI − rutas PM</span></td>
            <td class="num"><b>${R.hayDatos ? n0(R.teo) : '—'}</b> bolsas<span class="mini">${R.hayDatos ? n0(R.teoP) + ' parrillas' : ''}</span></td></tr>
          <tr><td class="l clave">Lun–Jue a imprimir<span class="mini">teórico − <input class="inqq" inputmode="numeric" style="width:52px" data-h2meta="1" value="${esc(R.meta)}" aria-label="Parrillas a restar de lunes a jueves"> parr</span></td>
            <td class="num">${R.hayDatos ? resLJ : '<span class="dim">—</span>'}</td></tr>
          <tr><td class="l clave">Vie a imprimir<span class="mini">teórico − venta sáb, lun y mar</span></td>
            <td class="num">${R.hayDatos ? resV : '<span class="dim">—</span>'}</td></tr>
        </tbody></table>
        ${usar ? `<div style="padding:8px 10px">${usar}</div>` : ''}</div>
      </div>${detV}`;
    /* Va a lo ancho de las dos columnas: son tres bloques lado a lado. */
    return tarjetaSec('5HD2', 'Bolsas a fechar para el empaque PM. Teórico a parrillas al entero más cercano; lo que falta, al 5 más cercano y a bolsas.', '', cuerpo, 'hd2', '')
      .replace('<div class="card" style="', '<div class="card" style="grid-column:1/-1;');
  }

  const tarjetaSec = (titulo, nota, tabla, extra, id, acciones) =>
    `<div class="card" style="margin-bottom:14px;padding:0;overflow:hidden">
      <div style="padding:12px 16px;display:flex;gap:10px;align-items:flex-start">
        <div style="flex:1">
        <h3 style="margin:0 0 3px;font-size:.95rem">${esc(titulo)}</h3>
        ${nota ? `<p class="sub" style="margin:0">${esc(nota)}</p>` : ''}
        </div>
        ${id ? `<div class="fila" style="gap:6px;flex-wrap:nowrap">${acciones || ''}
          <button class="btn sec mini" data-secmov="${id}" data-paso="-1" title="Mover antes" aria-label="Mover antes ${esc(titulo)}">▲</button>
          <button class="btn sec mini" data-secmov="${id}" data-paso="1" title="Mover después" aria-label="Mover después ${esc(titulo)}">▼</button></div>` : ''}
      </div>
      ${tabla ? `<div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0;max-height:none">
        ${tabla}</div>` : '<div style="border-top:1px solid var(--line)"></div>'}${extra || ''}</div>`;

  // ================= HISTORIAL =================
  const VISTAS = [
    { id: 'turno',  nombre: 'Por turno' },
    { id: 'planta', nombre: 'Por planta' },
    { id: 'clave',  nombre: 'Por clave' },
    { id: 'inv',    nombre: 'Inventario INV PM' },
    { id: 'venta',  nombre: 'Venta real' },
  ];

  /**
   * La venta real día por día y mes por mes. Sale de restar: lo que había más
   * lo que se produjo, menos lo que quedó en el conteo. No es el promedio que
   * mueve el sugerido —ése es histórico y se carga del libro—, es el dato de
   * cada día, que sirve para ver si ese promedio sigue valiendo.
   */
  function pintarVenta() {
    const V = window.Venta;
    const cont = $('#histVenta');
    const esCz5 = ui.ventaClave === 'CZ5';
    const serie = esCz5 ? V.serieCz5() : V.serieClave(ui.ventaClave);
    const meses = V.porMes(serie, 'venta');
    const unidad = esCz5 ? 'unidades' : 'bolsas';

    const opciones = `<option value="CZ5" ${esCz5 ? 'selected' : ''}>CZ5 · por empaque, en unidades</option>`
      + D.productos().filter((p) => p.activo !== false).map((p) =>
        `<option value="${esc(p.clave)}" ${ui.ventaClave === p.clave ? 'selected' : ''}>`
        + `${esc(p.clave)}${p.alias ? ` · ${esc(p.alias)}` : ''}</option>`).join('');

    const total = meses.reduce((a, m) => a + m.total, 0);
    const dias = meses.reduce((a, m) => a + m.dias, 0);

    cont.innerHTML = `<div class="card" style="margin-bottom:14px">
        <div class="fila" style="align-items:flex-end">
          <div class="campo"><label for="inVentaClave">Producto</label>
            <select id="inVentaClave" style="min-width:250px">${opciones}</select></div>
          <p class="sub" style="margin:0 0 6px">
            ${esCz5
              ? 'Disponible del día −  lo que quedó en el conteo, en unidades. Sólo salen los días con conteo de CZ5.'
              : 'Stock de ayer + lo producido − el INV PM del día, en bolsas. Sólo salen los días con INV PM.'}
          </p>
        </div>
      </div>
      <div class="kpis" style="margin-bottom:14px">
        ${kpi('Días con dato', dias)}
        ${kpi(`Venta total · ${unidad}`, n0(total))}
        ${kpi('Promedio por día', dias ? n0(Math.round(total / dias)) : '—')}
        ${kpi('Meses', meses.length)}
      </div>`
      + (meses.length ? `<div class="card" style="margin-bottom:14px">
          <h3 style="margin-top:0">Venta por mes <span class="dim" style="font-weight:400">· ${esc(unidad)}</span></h3>
          <div id="ventaGrafica"></div>
        </div>` : `<div class="aviso warn"><h4>Todavía no hay con qué calcular</h4>
          <p>${esCz5
            ? 'Hace falta el conteo de CZ5 de por lo menos un día. Se anota en Inventario.'
            : 'Hace falta el INV PM de por lo menos un día guardado.'}</p></div>`);

    /* La tabla de abajo: el mes y el detalle de los últimos días. */
    const filasMes = meses.slice().reverse().map((m) => `<tr>
      <td class="l clave">${esc(V.nombreMes(m.mes))}</td>
      <td class="num"><b>${n0(m.total)}</b></td>
      <td class="num dim">${m.dias}</td>
      <td class="num dim">${n0(m.prom)}</td>
      <td class="num dim">${n0(m.min)}</td>
      <td class="num dim">${n0(m.max)}</td></tr>`).join('');
    $('#theadHist').innerHTML = `<tr><th class="l">Mes</th><th>Venta ${esc(unidad)}</th>
      <th>Días</th><th>Promedio</th><th>Mínimo</th><th>Máximo</th></tr>`;
    $('#tbodyHist').innerHTML = filasMes
      || `<tr><td colspan="6" class="l dim" style="padding:18px">Sin meses que mostrar.</td></tr>`;

    if (meses.length) dibujarVenta(meses, unidad);
  }

  /** La gráfica de barras del mes, dibujada a mano como el resto del app. */
  function dibujarVenta(meses, unidad) {
    const caja = $('#ventaGrafica');
    if (!caja) return;
    const ultimos = meses.slice(-24);
    const ESC = 2;
    const ancho = Math.max(560, ultimos.length * 58 + 70);
    const alto = 260;
    const cv = document.createElement('canvas');
    cv.width = ancho * ESC; cv.height = alto * ESC;
    const g = cv.getContext('2d');
    const css = getComputedStyle(document.body);
    const tinta = css.getPropertyValue('--ink') || '#E8EEF6';
    const suave = css.getPropertyValue('--muted') || '#8A9AAE';
    const linea = css.getPropertyValue('--line') || '#24324A';
    const barra = css.getPropertyValue('--accent') || '#4ADE9B';

    const mx = 54, my = 18, pie = 34;
    const anchoUtil = ancho - mx - 16;
    const altoUtil = alto - my - pie;
    const tope = Math.max(...ultimos.map((m) => m.total), 1);
    /* Una escala redonda: la barra más alta no toca el techo. */
    const paso = Math.pow(10, Math.floor(Math.log10(tope)));
    const techo = Math.ceil(tope / paso) * paso;

    g.font = `${11 * ESC}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) {
      const v = (techo / 4) * i;
      const y = my + altoUtil - (altoUtil * i) / 4;
      g.strokeStyle = linea.trim(); g.lineWidth = 1 * ESC;
      g.beginPath(); g.moveTo(mx * ESC, y * ESC); g.lineTo((mx + anchoUtil) * ESC, y * ESC); g.stroke();
      g.fillStyle = suave.trim(); g.textAlign = 'right';
      g.fillText(v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)), (mx - 8) * ESC, y * ESC);
    }

    /* Con pocos meses la barra no se estira de lado a lado: queda del ancho
       de siempre y el grupo se centra, que es lo que se lee bien. */
    const w = Math.min(anchoUtil / ultimos.length, 92);
    const bw = w * 0.64;
    const centro = (anchoUtil - ultimos.length * w) / 2;
    ultimos.forEach((m, i) => {
      const h = (m.total / techo) * altoUtil;
      const x = mx + centro + i * w + (w - bw) / 2;
      g.fillStyle = barra.trim();
      g.fillRect(x * ESC, (my + altoUtil - h) * ESC, bw * ESC, h * ESC);
      g.fillStyle = suave.trim(); g.textAlign = 'center';
      g.save();
      g.translate((x + bw / 2) * ESC, (my + altoUtil + 12) * ESC);
      g.fillText(window.Venta.nombreMes(m.mes), 0, 0);
      g.restore();
      g.fillStyle = tinta.trim();
      g.font = `700 ${10 * ESC}px system-ui, sans-serif`;
      g.fillText(m.total >= 1000 ? `${Math.round(m.total / 1000)}k` : String(Math.round(m.total)),
        (x + bw / 2) * ESC, (my + altoUtil - h - 9) * ESC);
      g.font = `${11 * ESC}px system-ui, sans-serif`;
    });

    cv.style.cssText = 'max-width:100%;height:auto;display:block;border-radius:9px';
    caja.innerHTML = '';
    caja.appendChild(cv);
  }

  function pintarHistorial() {
    const fechas = Object.keys(D.estado.dias).sort().reverse();
    $('#kpisHist').innerHTML =
      kpi('Días guardados', fechas.length) +
      kpi('Primer día', fechas.length ? D.fechaCorta(fechas[fechas.length - 1]) : '—') +
      kpi('Último día', fechas.length ? D.fechaCorta(fechas[0]) : '—');

    $('#histTablas').innerHTML = X.tablasHistorial({}).map((t) =>
      `<button class="btn sec mini" type="button" data-tabla="${t.id}">${esc(t.titulo)}</button>`).join('');

    if (!fechas.length) {
      $('#avisosHist').innerHTML = '<div class="aviso"><h4>Todavía no hay días guardados</h4>'
        + '<p>Al terminar un día, el botón <b>Guardar el día</b> lo deja aquí. '
        + 'Si ya tienes historial en Excel, súbelo con <b>Subir historial de Excel</b>.</p></div>';
      $('#histVista').innerHTML = ''; $('#theadHist').innerHTML = ''; $('#tbodyHist').innerHTML = '';
      $('#histVenta').hidden = true;
      return;
    }
    $('#avisosHist').innerHTML = '';
    $('#histVista').innerHTML = VISTAS.map((v) =>
      `<button class="btn ${ui.vistaHist === v.id ? '' : 'sec'} mini" type="button" data-vista="${v.id}">${esc(v.nombre)}</button>`).join('');

    const esVenta = ui.vistaHist === 'venta';
    $('#histVenta').hidden = !esVenta;
    if (esVenta) { pintarVenta(); return; }

    const claves = D.claves();
    let th = '', tb = '';
    if (ui.vistaHist === 'turno') {
      th = `<tr><th class="l">Fecha</th><th class="l">Día</th>${D.TURNOS.map((t) => `<th>${esc(t.nombre)}</th>`).join('')}<th>Total QQ</th><th class="l"></th></tr>`;
      tb = fechas.map((f) => {
        const pt = D.porTurnoDe(f);
        const tot = D.TURNOS.reduce((a, t) => a + (Number(pt[t.id]) || 0), 0);
        return `<tr><td class="l">${esc(D.fechaCorta(f))}</td><td class="l dim">${esc(D.nombreDia(f))}</td>
          ${D.TURNOS.map((t) => celda(pt[t.id])).join('')}
          <td class="num"><b>${n2(tot)}</b></td>${acciones(f)}</tr>`;
      }).join('');
    } else if (ui.vistaHist === 'planta') {
      th = `<tr><th class="l">Fecha</th><th class="l">Día</th>${D.PLANTAS.map((p) => `<th>${esc(p.nombre)}</th>`).join('')}<th>Total QQ</th><th class="l"></th></tr>`;
      tb = fechas.map((f) => {
        const pp = D.porPlantaDe(f);
        const tot = D.PLANTAS.reduce((a, p) => a + (Number(pp[p.id]) || 0), 0);
        return `<tr><td class="l">${esc(D.fechaCorta(f))}</td><td class="l dim">${esc(D.nombreDia(f))}</td>
          ${D.PLANTAS.map((p) => celda(pp[p.id])).join('')}
          <td class="num"><b>${n2(tot)}</b></td>${acciones(f)}</tr>`;
      }).join('');
    } else if (ui.vistaHist === 'clave') {
      th = `<tr><th class="l">Fecha</th><th class="l">Día</th>${claves.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Total QQ</th><th class="l"></th></tr>`;
      tb = fechas.map((f) => {
        const pc = D.produccionDe(f);
        const tot = claves.reduce((a, c) => a + (Number(pc[c]) || 0), 0);
        return `<tr><td class="l">${esc(D.fechaCorta(f))}</td><td class="l dim">${esc(D.nombreDia(f))}</td>
          ${claves.map((c) => celda(pc[c])).join('')}
          <td class="num"><b>${n2(tot)}</b></td>${acciones(f)}</tr>`;
      }).join('');
    } else {
      th = `<tr><th class="l">Fecha</th><th class="l">Día</th>${claves.map((c) => `<th>${esc(c)}</th>`).join('')}<th class="l"></th></tr>`;
      tb = fechas.map((f) => {
        const r = D.migrar(D.estado.dias[f]);
        return `<tr><td class="l">${esc(D.fechaCorta(f))}</td><td class="l dim">${esc(D.nombreDia(f))}</td>
          ${claves.map((c) => { const v = r.invPM[c]; return `<td class="num ${v == null ? 'dim' : ''}">${v == null ? '—' : n0(v)}</td>`; }).join('')}
          ${acciones(f)}</tr>`;
      }).join('');
    }
    $('#theadHist').innerHTML = th;
    $('#tbodyHist').innerHTML = tb;
  }

  const celda = (v) => `<td class="num ${v ? '' : 'dim'}">${v ? n2(v) : '—'}</td>`;
  const acciones = (f) => `<td class="l">${(() => { const ps = Object.values((D.estado.dias[f] || {}).paros || {}).concat(parosQueSiguen(f)); return ps.length ? `<span class="chip falta" title="${esc(ps.map((p) => (D.TURNOS.find((x) => x.id === p.turno) || {}).nombre + ': ' + p.falla).join(' · '))}">⚠ ${ps.length === 1 ? 'Paro' : ps.length + ' paros'}</span> ` : ''; })()}<button class="btn sec mini" data-abrir="${f}">Abrir</button>`
    + `<button class="btn sec mini" data-borrar="${f}">Borrar</button></td>`;

  /** Descarga una sola tabla del historial. */
  async function exportarTabla(id) {
    const fechas = Object.keys(D.estado.dias);
    if (!fechas.length) { aviso('No hay días guardados.', 'err'); return; }
    espera(true, 'Armando el Excel…');
    try {
      const todas = X.tablasHistorial(D.estado.dias);
      const t = id === 'todo' ? null : todas.find((x) => x.id === id);
      const hojas = t ? [t] : todas;
      const { blob } = await X.escribirLibro(hojas, 'historial.xlsx');
      const hoy = D.hoyISO().replace(/-/g, '_');
      const r = await descargar(blob, t ? `${t.nombre.replace(/[^\w]+/g, '_')}_${hoy}.xlsx` : `Historial_Produccion_${hoy}.xlsx`, TIPO_XLSX);
      if (r.modo === 'cancelado') return;
      aviso((t ? `Exportado ${t.titulo}` : `Exportados ${fechas.length} días en ${hojas.length} tablas`) + donde(r) + '.');
    } catch (err) { aviso('No se pudo exportar: ' + err.message, 'err'); }
    finally { espera(false); }
  }

  /**
   * Los pedidos a Excel. Sale lo que la lista está mostrando, con los dos
   * filtros puestos: así lo que se ve es lo que se exporta. Los archivados
   * —entregados de hace más de ocho días— van en su propia hoja, porque de
   * la pantalla ya no se alcanzan y en el archivo sí hacen falta.
   */
  async function exportarPedidos(visibles) {
    const X = window.Excel;
    espera(true, 'Armando el Excel…');
    try {
      const hojas = [X.tablaPedidos(visibles, 'Pedidos', 'Pedidos por día de entrega')];
      const viejos = Object.values(D.pedidosViejos() || {});
      if (viejos.length) {
        hojas.push(X.tablaPedidos(viejos, 'Archivados', 'Pedidos cerrados y archivados'));
      }
      const { blob } = await X.escribirLibro(hojas, 'pedidos.xlsx');
      const hoy = D.hoyISO().replace(/-/g, '_');
      const r = await descargar(blob, `Pedidos_${hoy}.xlsx`, TIPO_XLSX);
      if (r.modo === 'cancelado') return;
      aviso(`Exportados ${n0(visibles.length)} pedidos`
        + (viejos.length ? ` y ${n0(viejos.length)} archivados` : '') + donde(r) + '.');
    } catch (err) { aviso('No se pudo exportar: ' + err.message, 'err'); }
    finally { espera(false); }
  }

  // ================= AJUSTES =================
  /** «LUNES 23/11/2026 · 10:32» para nombrar una copia de parámetros. */
  function cuandoCopia(iso) {
    const t = new Date(iso);
    if (Number.isNaN(t.getTime())) return 'sin fecha';
    const f = D.aISO(t);
    return `${D.nombreDia(f)} ${D.fechaLarga(f)} · ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  }

  /** Pone unos parámetros guardados como los de ahora, después de preguntar. */
  async function aplicarCopiaParams(params, de) {
    if (!params || typeof params !== 'object') { aviso('Esa copia no trae parámetros.', 'err'); return; }
    const si = await preguntar('Volver a una copia de parámetros',
      `<p>La configuración regresa a como estaba el <b>${esc(de)}</b>: turnos, topes, productos,
         calendario, feriados y márgenes.</p>
       <p>Inventario, pedidos, promedios e historial no se tocan. Antes de cambiar se guarda una
         copia de lo que hay ahora, por si quieres regresar.</p>`, 'Volver');
    if (!si) return;
    D.guardarCopiaParams(`antes de volver al ${de}`);
    D.estado.params = D.fusionarParams(params);
    D.guardarParams(); pintarParametros(); pintarProduccion();
    aviso(`Parámetros de vuelta al ${de}.`);
  }

  function pintarParametros() {
    const P = D.estado.params;
    const cal = P.calendario.map((c, i) => `<tr>
      <td class="l clave">${esc(D.DIAS[i])}</td>
      ${D.PLANTAS.map((x) => `<td class="l"><label class="sw">
        <input type="checkbox" data-calp="${i}" data-pid="${x.id}" ${(c.plantas || {})[x.id] ? 'checked' : ''}>
        produce</label></td>`).join('')}
      <td><input class="inqq" inputmode="decimal" data-calf="${i}" value="${c.factor}" aria-label="Factor de ${D.DIAS[i]}"></td>
    </tr>`).join('');

    const turnos = D.TURNOS.map((t) => {
      const c = P.turnos[t.id];
      /* Los que rotan no llevan selector: el momento se los da la rotación. */
      const mom = t.rota
        ? `<span class="chip mom">${esc(D.momentoDeTurno(t.id, ui.fecha))}</span><span class="mini">rota cada domingo</span>`
        : `<select data-tmom="${t.id}" aria-label="Momento de ${t.nombre}">
            ${['AM', 'PM'].map((m) => `<option value="${m}" ${D.momentoDeTurno(t.id) === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>`;
      return `<tr><td class="l clave">${esc(t.nombre)}<span class="mini">${esc(t.papel)}</span></td>
        <td><select data-tpl="${t.id}" aria-label="Planta de ${t.nombre}">
          ${D.PLANTAS.map((x) => `<option value="${x.id}" ${D.plantaDeTurno(t.id) === x.id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}
        </select></td>
        <td class="l">${mom}</td>
        <td><input class="inqq" inputmode="decimal" data-tope="${t.id}" value="${c.tope}" aria-label="Tope ${t.nombre}"></td>
        <td><input class="inqq" inputmode="decimal" data-min="${t.id}" value="${c.minimo}" aria-label="Mínimo ${t.nombre}"></td>
        <td><label class="sw"><input type="checkbox" data-tact="${t.id}" ${c.activo !== false ? 'checked' : ''}> activo</label></td>
        <td><label class="sw" title="Sin esto el turno se sigue viendo y se le puede escribir a mano, pero «Calcular y repartir» no le pone nada">
          <input type="checkbox" data-trep="${t.id}" ${c.activo === false ? 'disabled' : ''}
            ${c.activo !== false && c.reparte !== false ? 'checked' : ''}> reparte</label></td></tr>`;
    }).join('');

    const topePlanta = {};
    D.PLANTAS.forEach((x) => {
      topePlanta[x.id] = D.turnosDePlanta(x.id)
        .filter((t) => (P.turnos[t.id] || {}).activo !== false)
        .reduce((a, t) => a + (Number((P.turnos[t.id] || {}).tope) || 0), 0);
    });

    const familias = D.FAMILIAS.map((f) => {
      const c = P.familias[f.id];
      return `<tr><td class="l clave">${esc(f.nombre)}</td>
        <td><input class="inqq" inputmode="numeric" data-fvu="${f.id}" value="${c.vidaUtil}" aria-label="Vida útil ${f.nombre}"></td>
        <td><input class="inqq" inputmode="numeric" data-fmd="${f.id}" value="${c.minDespacho}" aria-label="Mínimo al despachar ${f.nombre}"></td>
        <td><input class="inqq" inputmode="decimal" data-fco="${f.id}" value="${c.colchon}" aria-label="Colchón ${f.nombre}"></td>
        <td><input class="inqq" inputmode="numeric" data-fant="${f.id}" value="${c.anticipacion ?? ''}"
            placeholder="${P.pedidos.anticipacion}" aria-label="Anticipación de pedidos ${f.nombre}"></td>
        <td class="num dim">${Math.max(1, c.vidaUtil - c.minDespacho)} d</td></tr>`;
    }).join('');

    const prods = D.productos().map((p) => {
      const c = P.prod[p.clave], pol = C.politica(P, p.clave);
      /* Junto a cada turno marcado va el tope de la clave en ese turno: hasta
         ahí se le da y lo que falte pasa al siguiente. Vacío = sin tope. */
      const chips = D.TURNOS.map((t) => {
        const on = (c.turnos || []).includes(t.id);
        const tt = (c.topeTurno || {})[t.id];
        return `<label class="sw turnochip" title="${esc(t.nombre)} · ${esc(D.plantaDeTurno(t.id))}">
        <input type="checkbox" data-pt="${p.clave}" data-tid="${t.id}" ${on ? 'checked' : ''}> ${esc(t.nombre)}${on
          ? ` <input class="inqq mini3" inputmode="decimal" data-ptt="${p.clave}" data-tid="${t.id}"
              value="${tt ?? ''}" placeholder="tope" title="Máximo QQ de ${esc(p.clave)} en ${esc(t.nombre)}; vacío = sin tope"
              aria-label="Tope de ${esc(p.clave)} en ${esc(t.nombre)}" style="width:52px">` : ''}</label>`;
      }).join('');
      const des = C.turnosUtiles(P, p.clave).desajuste;
      return `<tr${des ? ' class="ojo"' : ''}>
        <td class="l clave">${esc(p.clave)}${des ? '<span class="mini neg">sin turno en su planta</span>' : ''}</td>
        <td class="l pz">${D.PLANTAS.map((x) => `<label class="sw" title="${esc(x.nombre)}">
          <input type="checkbox" data-ppl="${p.clave}" data-plid="${x.id}"
            ${(c.plantas || {})[x.id] ? 'checked' : ''}> ${esc(x.id)}</label>`).join('')}</td>
        <td>${c.rendMadre ? `<span title="Viene de la tabla madre Rendimientos y capacidades del Centro de Control. Se cambia allá."><b>${n0(c.rend)}</b> <span class="mini">madre</span></span>` : `<input class="inqq" inputmode="decimal" data-prend="${p.clave}" value="${c.rend}" aria-label="Rendimiento ${p.clave}">`}</td>
        <td><input class="inqq" inputmode="decimal" step="0.01" data-pmult="${p.clave}" value="${c.mult}" aria-label="Múltiplo ${p.clave}"></td>
        <td><input class="inqq" inputmode="decimal" data-pcol="${p.clave}" value="${c.colchon ?? ''}" placeholder="${pol.colchon}" aria-label="Colchón ${p.clave}"></td>
        <td><input class="inqq" inputmode="numeric" data-pvu="${p.clave}" value="${c.vidaUtil ?? ''}" placeholder="${pol.vidaUtil}" aria-label="Vida útil ${p.clave}"></td>
        <td><input class="inqq" inputmode="decimal" data-pmax="${p.clave}" value="${c.maxDia ?? ''}" placeholder="sin tope" aria-label="Máximo diario ${p.clave}"></td>
        <td><select data-prep="${p.clave}" aria-label="Reparto ${p.clave}" style="min-width:118px">
          <option value="cascada" ${c.reparto !== 'porcentaje' ? 'selected' : ''}>Por orden</option>
          <option value="porcentaje" ${c.reparto === 'porcentaje' ? 'selected' : ''}>Por porcentaje</option>
        </select>${c.reparto === 'porcentaje' ? `<span class="mini">${esc((c.turnos || [])
            .map((t) => `${(D.turnoPorId[t] || {}).nombre || t} ${Number((c.pesos || {})[t]) || 0}%`)
            .join(' · '))}</span>` : ''}</td>
        <td class="l chips">${chips}</td>
        <td><label class="sw"><input type="checkbox" data-pcon="${p.clave}" ${c.prodEnConteo ? 'checked' : ''}></label></td>
        <td><label class="sw" title="Produce parejo en los días de la semana en vez de cubrir los próximos días. Para claves que un cliente compra en bloques."><input type="checkbox" data-pniv="${p.clave}" ${c.nivelado ? 'checked' : ''}></label></td>
        <td><label class="sw"><input type="checkbox" data-pact="${p.clave}" ${c.activo !== false ? 'checked' : ''}></label></td>
        <td class="l acc">
          <button class="btn sec mini" type="button" data-editar="${esc(p.clave)}">Editar</button>
          <button class="btn sec mini" type="button" data-quitar="${esc(p.clave)}" title="Quitar del catálogo" aria-label="Quitar ${esc(p.clave)}">×</button></td></tr>`;
    }).join('');

    const dif = (P.diferenciados || []).map((d, i) => {
      const partes = d.partes.map((x, j) => `<span class="parte edit">
        <input class="inqq mini3 cl" data-dpc="${i}" data-j="${j}" value="${esc(x.clave)}" aria-label="Clave de la parte">
        <span>×</span>
        <input class="inqq mini3" inputmode="decimal" data-dpm="${i}" data-j="${j}" value="${x.mult}" aria-label="Multiplicar por">
        <span>÷</span>
        <input class="inqq mini3" inputmode="decimal" data-dpd="${i}" data-j="${j}" value="${x.div}" aria-label="Dividir entre">
        <button class="x" type="button" data-dquitar="${i}" data-j="${j}" aria-label="Quitar la parte">×</button></span>`).join('');
      return `<tr>
        <td class="l clave">${esc(d.destino)}</td>
        <td class="l">${partes}<button class="btn sec mini" type="button" data-dmas="${i}">+ parte</button></td>
        <td><label class="sw"><input type="checkbox" data-dact="${i}" ${d.activo !== false ? 'checked' : ''}></label></td>
        <td class="l"><button class="btn sec mini" type="button" data-dborrar="${i}">Borrar</button></td></tr>`;
    }).join('');

    $('#paramCuerpo').innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <h3>Cómo se calcula el horizonte</h3>
        <p class="sub">Cuántos días de venta tiene que aguantar lo que se produce hoy.</p>
        <div class="fila">
          <div class="campo"><label for="inModo">Modo</label>
            <select id="inModo" style="min-width:210px">
              <option value="calendario">Hasta la próxima corrida</option>
              <option value="tabla">Según la tabla de días</option>
              <option value="fijo">Número fijo de días</option>
            </select></div>
          <div class="campo"><label for="inCorte">Cubrir hasta la corrida N°</label>
            <input type="number" id="inCorte" min="1" max="5" style="width:110px" value="${P.cortePorProduccion}"></div>
          <div class="campo"><label for="inFijo">Días fijos</label>
            <input type="number" id="inFijo" min="1" max="14" style="width:110px" value="${P.horizonteFijo}"></div>
          <div class="campo"><label for="inFactor2">Factor temporada</label>
            <input type="number" id="inFactor2" step="0.05" min="0" style="width:110px" value="${P.factorTemporada}"></div>
          <div class="campo"><label for="inFactorDic">Diciembre automático</label>
            <label style="display:flex;gap:6px;align-items:center;min-height:40px" title="Del 1 al 31 de diciembre usa el factor de cada día según 2024 y 2025 en lugar del manual"><input type="checkbox" id="inFactorDic"${P.factorDicAuto !== false ? ' checked' : ''}> 1.10 · 1.15 · 1.20 · luego baja</label></div>
          <div class="campo"><label for="inAnt">Anticipación de pedidos (d)</label>
            <input type="number" id="inAnt" min="0" max="14" style="width:110px" value="${P.pedidos.anticipacion}"></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Días de venta a cubrir</h3>
        <p class="sub">
          Para cada día de cálculo se marca qué días de venta tiene que aguantar la producción.
          Cada familia puede tener su propia tabla.
        </p>
        <div class="fila" style="margin-bottom:10px">
          <div class="campo"><label for="selFam">Tabla de</label>
            <select id="selFam" style="min-width:200px">
              <option value="">General (todas las familias)</option>
              ${D.FAMILIAS.map((f) => `<option value="${f.id}">${esc(f.nombre)}</option>`).join('')}
            </select></div>
          <div class="campo" id="cpPropia" hidden><label>&nbsp;</label>
            <label class="sw"><input type="checkbox" id="chkPropia"> Tabla propia de esta familia</label></div>
          <div class="campo"><label>&nbsp;</label>
            <button class="btn sec mini" type="button" id="btnDesdeCal">Generar desde el calendario</button></div>
        </div>
        <div id="matrizCont"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Turnos y topes</h3>
        <p class="sub">El tope son los quintales que el turno alcanza a hacer. El mínimo obliga a dejarlo trabajando aunque el sugerido sea cero.
          El momento dice si el turno es de mañana o de tarde: con eso se sabe a quién apaga un feriado de medio día y de quién sale la columna QQ PM Z2 de la hoja de bolsa.
          <br><b>Activo</b> decide si el turno existe: apagado desaparece de Producción. <b>Reparte</b> decide si
          «Calcular y repartir» le pone quintales: apagado el turno se sigue viendo y se le puede escribir a mano,
          pero el reparto lo salta y su tope deja de contar como capacidad. El sugerido de cada clave no cambia.</p>
        <div class="tablabox"><table><thead><tr><th class="l">Turno</th><th class="l">Planta</th><th class="l">Momento</th><th>Tope QQ</th><th>Mínimo QQ</th><th class="l">Activo</th><th class="l">Reparte</th></tr></thead><tbody>${turnos}</tbody></table></div>
        <p class="dim" style="font-size:.84rem;margin:10px 2px">
          Capacidad por planta: ${D.PLANTAS.map((x) => `<b>${esc(x.nombre)}</b> ${n2(topePlanta[x.id])} QQ`).join(' · ')}.</p>
        <div class="fila" style="margin-top:12px;align-items:flex-end">
          <div class="campo"><label for="inRotDesde">Semana de referencia (un domingo)</label>
            <input type="date" id="inRotDesde" value="${esc(P.rotacion.desde)}" style="min-width:160px"></div>
          <div class="campo"><label for="inRotAm">Esa semana trabajó de mañana</label>
            <select id="inRotAm" style="min-width:130px">
              ${D.rotacionDe(P.rotacion.desde).map((t) =>
                `<option value="${t.id}" ${P.rotacion.amPrimero === t.id ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}
            </select></div>
          <p class="dim" style="font-size:.84rem;margin:0 0 6px">
            Byron y Julio se cambian la mañana por la tarde cada domingo. Esta semana:
            ${D.rotacionDe(ui.fecha).map((t) => `<b>${esc(t.nombre)}</b> ${t.momento}`).join(' · ')}.</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Vida útil por familia</h3>
        <p class="sub">
          La cobertura máxima sale de la vida útil menos los días que el producto debe conservar al despacharse.
          La anticipación vacía hereda la general de arriba: son los días que hay entre producir un pedido especial y entregarlo.
        </p>
        <div class="tablabox"><table><thead><tr><th class="l">Familia</th><th>Vida útil (d)</th><th>Mínimo al despachar (d)</th><th>Colchón (d)</th><th>Anticip. pedidos (d)</th><th>Cobertura máx.</th></tr></thead><tbody>${familias}</tbody></table></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Calendario de producción</h3>
        <p class="sub">
          Cada planta tiene su propio calendario. Los días sin producción alargan el horizonte:
          si Zona 18 no trabaja el domingo, su viernes tiene que cubrir hasta el lunes, mientras que
          Zona 2, que sí trabaja el domingo, cubre menos días.
        </p>
        <div class="tablabox"><table><thead><tr><th class="l">Día</th>
          ${D.PLANTAS.map((x) => `<th class="l">${esc(x.nombre)}</th>`).join('')}
          <th>Factor de venta</th></tr></thead><tbody>${cal}</tbody></table></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Feriados</h3>
        <p class="sub">
          En panadería el feriado no es un día sin trabajo: se descansa el día anterior y se
          produce el día del feriado. Al agregar uno queda así, y de ahí se cambia celda por
          celda tocándola. Las filas de empaque son para el equipo: no entran al cálculo.
        </p>
        <div class="fila" style="margin-bottom:10px">
          <div class="campo"><label for="inFerFecha">Fecha del feriado</label>
            <input type="date" id="inFerFecha" style="min-width:160px"></div>
          <div class="campo"><label for="inFerNom">Nombre</label>
            <input type="text" id="inFerNom" placeholder="Feriado" style="min-width:150px"></div>
          <div class="campo"><label>&nbsp;</label>
            <button class="btn ghost mini" type="button" id="btnAddFeriado">Agregar feriado</button></div>
        </div>
        <div id="feriados"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Productos</h3>
        <p class="sub">El múltiplo admite dos decimales. Colchón y vida útil vacíos heredan los de la familia.
          <b>Nivelada</b> produce parejo en la semana —para claves que un cliente compra en bloques, como BELCA— y un pedido de ese día reemplaza al promedio si es mayor.</p>
        <div class="fila" style="margin-bottom:10px">
          <button class="btn ghost mini" type="button" id="btnNuevoProd">Agregar producto</button>
          <span class="dim" style="font-size:.84rem">«Editar» sirve para cambiar la clave, por ejemplo IN16 a LS19B, sin perder el historial.</span>
        </div>
        <div class="tablabox"><table><thead><tr>
          ${th2('Clave', '', 'l')}${th2('Planta', '', 'l')}${th2('Bolsas/QQ', '')}${th2('Múltiplo QQ', '')}
          ${th2('Colchón', 'vacío = familia')}${th2('Vida útil', 'vacío = familia')}
          ${th2('Máx QQ/día', 'moldes × vueltas')}${th2('Reparto', 'entre sus turnos')}
          ${th2('Turnos que la pueden hacer', 'y su tope QQ en cada uno', 'l')}${th2('Prod. ya en el conteo', '')}
          ${th2('Nivelada', 'pareja en la semana')}${th2('Activo', '')}<th class="l"></th></tr></thead>
          <tbody>${prods}</tbody></table></div>
        <p class="dim" style="font-size:.84rem;margin:10px 2px">
          «Prod. ya en el conteo» es para el producto que se hace de mañana y que el INV PM de ese día ya trae adentro:
          su producción no se vuelve a sumar en el teórico PM.
          <br><b>Máx QQ/día</b> corta el sugerido: por mucho que haga falta, no hay más moldes ni más vueltas.
          Se junta con el tope del turno, y manda el que sea menor.
          <br><b>Reparto</b> dice cómo se parte entre sus turnos: <b>por orden</b> llena el primero de la lista
          y pasa al siguiente; <b>por porcentaje</b> le da a cada uno su parte, redondeando hacia arriba.
          Los porcentajes se ponen en «Editar».
          <br><b>Colchón</b> y <b>vida útil</b> vacíos heredan los de la familia; con un número puesto,
          ese producto manda sobre su familia.</p>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Productos diferenciados</h3>
        <p class="sub">
          Presentaciones distintas del mismo producto. El inventario de la clave destino sale de sumar sus partes:
          cada una aporta <b>valor × multiplicar ÷ dividir</b>, y el total se aproxima al entero de abajo.
        </p>
        <div class="fila" style="margin-bottom:10px">
          <button class="btn ghost mini" type="button" id="btnNuevoDif">Agregar cálculo</button>
        </div>
        <div class="tablabox"><table><thead><tr>
          <th class="l">Clave destino</th><th class="l">Partes</th><th>Activo</th><th class="l"></th></tr></thead>
          <tbody>${dif}</tbody></table></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Presentaciones de pedido</h3>
        <p class="sub">
          El empaque con que el cliente pide. Cada una dice a qué <b>producto madre</b> del
          catálogo le pega: la presentación no tiene sugerido propio, lo que se pida mueve el
          sugerido de esa clave. La <b>equivalencia</b> es cuántas bolsas de la madre vale una
          bolsa de ésta; en blanco se calcula dividiendo las unidades por bolsa de acá entre las
          de la madre, y si la madre no las tiene puestas vale 1.
        </p>
        <div class="fila" style="margin-bottom:10px">
          <button class="btn ghost mini" type="button" id="btnPresNuevaParam">Agregar presentación</button>
          <input type="search" id="buscaPres" placeholder="Buscar código o descripción"
            style="min-width:240px" value="${esc(ui.buscaPres || '')}">
          <span class="dim" style="font-size:.84rem" id="presCuenta"></span>
        </div>
        <div id="avisosPres"></div>
        <div id="tablaPres"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Impresión de bolsa</h3>
        <p class="sub">
          Qué filas salen en esa hoja y en qué orden. Cada ficha es una fila de la hoja: una clave
          que se hace en dos plantas lleva una por planta, y se puede quitar una sin tocar la otra.
          Lo que no se imprime sólo estorba a la hora de decidir, así que acá se quita; una clave
          nueva entra sola, al final. Para mover una fila, agarrá la ficha del asa
          <span class="agarre">⠿</span> y arrastrala a donde la querés.
        </p>
        <div class="fila" style="margin-bottom:10px">
          <button class="btn ghost mini" type="button" id="btnBolsaTodas">Marcar todas</button>
          <button class="btn sec mini" type="button" id="btnBolsaNinguna">Quitar todas</button>
          <button class="btn sec mini" type="button" id="btnBolsaOrden">Orden de siempre</button>
          <span class="dim" style="font-size:.84rem" id="bolsaCuenta"></span>
        </div>
        <div id="bolsaClaves"></div>
        <h4 class="subrot" style="margin-top:18px">De dónde salen los quintales</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          La hoja toma la producción sola, del reparto. Acá se dice, clave por clave y turno por
          turno, si esos quintales cuentan para <b>PROD AM</b> o para <b>PROD PM</b>, y si se leen
          del <b>día a producir</b> o del <b>día anterior</b>. Un turno en «—» no entra.
          Sin tocar nada, cada turno cuenta en su propio momento y en el día a producir.
          <button class="btn sec mini" type="button" id="btnBolsaFuentesDef"
            style="margin-left:6px">Volver a lo de siempre</button>
        </p>
        <div id="bolsaFuentes"></div>
        <h4 class="subrot" style="margin-top:18px">Margen de seguridad</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          El colchón sobre lo producido: <b>A IMPRIMIR = producción × (1 + margen) − OH</b>,
          redondeado a la decena de arriba. El <b>día de estimado</b> es aquel en que la hoja se
          arma contra el promedio de domingos, que arriesga más porque esa producción todavía no
          existe. Una clave en blanco usa el general. <b>MU1 y las filas de ingreso manual no
          llevan margen</b>: esas cantidades se escriben a mano.
        </p>
        <div class="fila" style="align-items:flex-end;margin:0 2px 10px">
          <div class="campo"><label for="inMargenDef">General (%)</label>
            <input class="inqq" inputmode="decimal" id="inMargenDef" style="width:110px"></div>
          <div class="campo"><label for="inMargenEst">Día de estimado (%)</label>
            <input class="inqq" inputmode="decimal" id="inMargenEst" style="width:130px"></div>
        </div>
        <div id="bolsaMargen"></div>
        <h4 class="subrot" style="margin-top:18px">El domingo que se imprime el sábado</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          La bolsa del domingo se manda a imprimir el sábado, cuando esa producción todavía no
          existe. Los sábados la hoja le suma encima el promedio de los últimos domingos
          capturados de esa planta, turno por turno, y cada turno entra por la cubeta que tenga
          puesta arriba. Un domingo sin nada capturado no cuenta como cero: se salta.
        </p>
        <div class="fila" style="align-items:flex-end;margin:0 2px 4px">
          <label class="sw"><input type="checkbox" id="chkBolsaDom"> Sumar el domingo estimado</label>
          <div class="campo"><label for="inBolsaDomPlanta">Planta</label>
            <select id="inBolsaDomPlanta" style="min-width:150px">
              ${D.PLANTAS.map((x) => `<option value="${x.id}">${esc(x.nombre)}</option>`).join('')}
            </select></div>
          <div class="campo"><label for="inBolsaDomSem">Domingos a promediar</label>
            <input class="inqq" inputmode="numeric" id="inBolsaDomSem" style="width:90px"></div>
        </div>
        <h4 class="subrot" style="margin-top:18px">Cantidades fijas por día de la semana</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          Las claves que se cuentan a mano pueden llevar una cantidad fija en ciertos días: bolsa
          que se manda a imprimir sin esperar producción, porque el dato se sabe de antemano.
          Se marcan los días y se escribe la cantidad; sin días o sin cantidad no pasa nada.
          En la hoja el número sale en gris, y lo que se escriba encima manda ese día.
        </p>
        <div id="bolsaFijos"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Traslados a Zona 2</h3>
        <p class="sub">
          El pan que se hornea en Zona 18 y se empaca en Zona 2. Cada mañana se compara el
          <b>conteo de anoche</b> contra la <b>venta de hoy</b>: lo que falta baja. Las bolsas se
          pasan a unidades y de ahí a parrillas con las <b>unidades sin empacar</b> que cabe una,
          que no es lo mismo que las bolsas por parrilla del producto ya empacado.
        </p>
        <div class="fila" style="align-items:flex-end;margin:0 2px 4px">
          <label class="sw"><input type="checkbox" id="chkTrasArrastre">
            Descontar las parrillas de arrastre</label>
          <div class="campo"><label for="inTrasCarga">Cómo se carga</label>
            <select id="inTrasCarga" style="min-width:230px">
              <option value="completos">Completar a los que caben enteros</option>
              <option value="orden">Por orden estricto de urgencia</option>
            </select></div>
        </div>
        <h4 class="subrot" style="margin-top:18px">Claves que bajan</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          <b>Uni × parrilla</b> son las unidades sin empacar que lleva una parrilla. La
          <b>regla</b> dice cómo entra la clave: por el conteo contra la venta, porque se produjo
          el día anterior —el caso del 12BLL— o todos los días.
        </p>
        <div id="trasClaves"></div>
        <h4 class="subrot" style="margin-top:18px">Camiones</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          En el orden en que salen. <b>Total</b> es la capacidad del furgón y <b>arrastre</b> las
          parrillas vacías que vienen de vuelta; lo que queda es lo que puede llevar producto.
          Un camión sin días marcados no entra en el plan.
        </p>
        <div id="trasCamiones"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Lector de fotos</h3>
        <p class="sub">Leer letra manuscrita necesita una llave de la API de Anthropic. Elige dónde guardarla; los pasos están en LECTOR.md.</p>
        <div class="fila" style="gap:16px">
          <label class="sw"><input type="radio" name="modoLector" id="modoLlave"> Llave en este dispositivo</label>
          <label class="sw"><input type="radio" name="modoLector" id="modoServidor"> Servidor propio</label>
          <span class="dim" id="estadoLector"></span>
        </div>
        <div class="fila" style="margin-top:10px">
          <div class="campo" id="cpKey" hidden><label for="inKey">Llave</label>
            <input type="password" id="inKey" placeholder="sk-ant-..." autocomplete="off" style="min-width:260px"></div>
          <div class="campo" id="cpUrl" hidden><label for="inUrl">Dirección del lector</label>
            <input type="url" id="inUrl" placeholder="https://tu-app.vercel.app/api/extract" style="min-width:300px"></div>
          <div class="campo"><label for="inModelo">Modelo</label>
            <input type="text" id="inModelo" style="min-width:180px"></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Dónde se guardan los archivos</h3>
        <p class="sub">
          El PDF y las imágenes del resumen, el Excel del historial y el respaldo. Por defecto van
          a la carpeta de Descargas del navegador.
        </p>
        <div class="fila" id="carpFila"></div>
        <p class="dim" style="font-size:.84rem;margin:11px 2px 0" id="carpNota"></p>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Pedidos en su propia app</h3>
        <p class="sub">
          Los pedidos se mudaron a la app <b>Pedidos</b>. Encendido, Producción deja de capturarlos
          y toma de allá los que suman al sugerido —los de este equipo y, con la clave de Pedidos,
          los de la nube—. Se elige <b>por equipo</b>. Los pedidos que tenía Producción no se borran:
          si lo apagas, vuelven tal como estaban. Antes de encenderlo, abre Pedidos desde el Centro de
          Control y usa «Traer pedidos y catálogo».
        </p>
        <div class="fila">
          <label class="sw"><input type="checkbox" id="chkPedExt"> Tomar los pedidos de la app Pedidos</label>
          <div class="campo"><label for="inPedExtClave">Clave de Pedidos</label>
            <input type="password" id="inPedExtClave" autocomplete="off" placeholder="la misma que en la app Pedidos" style="min-width:240px"></div>
          <div class="campo"><label>&nbsp;</label>
            <button class="btn ghost mini" type="button" id="btnPedExtYa">Leer ahora</button></div>
        </div>
        <p class="dim" style="font-size:.84rem;margin:11px 2px 0" id="estadoPedExt"></p>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Sincronizar entre equipos</h3>
        <p class="sub">
          Para que la laptop y la tablet trabajen sobre los mismos datos. Se mezcla por partes:
          si capturaste el inventario en una y repartiste la producción en la otra, se conservan las dos.
        </p>
        <div class="fila">
          <label class="sw"><input type="checkbox" id="chkSync"> Sincronización encendida</label>
          <div class="campo"><label for="inSyncClave">Clave de sincronización</label>
            <input type="password" id="inSyncClave" autocomplete="off" placeholder="la misma en los dos equipos" style="min-width:240px"></div>
          <div class="campo"><label>&nbsp;</label>
            <button class="btn ghost mini" type="button" id="btnSyncYa">Sincronizar ahora</button></div>
          <div class="campo"><label>&nbsp;</label>
            <button class="btn sec mini" type="button" id="btnSyncOlvidar">Empezar de cero</button></div>
        </div>
        <p class="dim" style="font-size:.84rem;margin:11px 2px 0" id="estadoSync"></p>
        <h4 class="subrot" style="margin-top:18px">Qué se sincroniza desde este equipo</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          Se elige <b>por equipo</b> y no viaja con la sincronización: la tablet puede quedarse
          sin los pedidos mientras la laptop los lleva. Una parte apagada no se manda ni se trae
          —lo de acá se queda acá y lo del servidor queda como estaba—, pero se sigue guardando
          en este equipo. Al volver a encenderla, si los dos lados dicen lo mismo no pregunta
          nada; si difieren, pregunta una vez cuál vale.
        </p>
        <div id="syncPartes"></div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Mis valores por defecto</h3>
        <p class="sub">
          Cuando la configuración de arriba ya quedó como la quieres, guárdala como tu punto de partida.
          Desde ahí puedes probar cambios y volver a lo tuyo sin perder la calibración.
        </p>
        <div class="fila">
          <button class="btn ghost" id="btnFijarDef" type="button">Sobrescribir con lo que hay ahora</button>
          <button class="btn sec" id="btnVolverDef" type="button">Volver a mis valores</button>
          <button class="btn sec" id="btnResetParam" type="button">Volver a los de fábrica</button>
        </div>
        <p class="dim" style="font-size:.84rem;margin:11px 2px 0" id="estadoDef"></p>
        <h4 class="subrot" style="margin-top:16px">Copias por fecha</h4>
        <p class="dim" style="font-size:.84rem;margin:0 2px 10px">
          Cada vez que sobrescribes queda una copia con su fecha y hora, sin borrar las anteriores.
          Si elegiste carpeta, también queda un archivo en <b>Parametros</b>, que sobrevive aunque
          se borre el navegador.
        </p>
        <div class="fila">
          <select id="selCopiaParam" style="min-width:260px"></select>
          <button class="btn sec" id="btnVolverCopia" type="button">Volver a esta copia</button>
          <button class="btn ghost" id="btnAbrirCopia" type="button">Abrir copia de archivo</button>
          <input type="file" id="fileCopiaParam" accept=".json,application/json" hidden>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h3>Datos desde el libro de cálculo</h3>
        <p class="sub">Trae rendimientos e inventario de <b>Calculo_Produccion_IA.xlsx</b> sin tener que escribirlos.</p>
        <div class="fila">
          <button class="btn ghost" id="btnImportRend" type="button">Traer rendimientos</button>
          <input type="file" id="fileRend" accept=".xlsx" hidden>
        </div>
      </div>`;

    $('#inModo').value = P.horizonteModo;
    $('#selFam').value = ui.famMatriz || '';
    $('#chkSync').checked = window.Sync.cfg('syncOn') === '1';
    $('#inSyncClave').value = window.Sync.clave();
    $('#chkPedExt').checked = window.PedidosExt.activo();
    $('#inPedExtClave').value = window.PedidosExt.clave();
    pintarPedExt();
    pintarSync();
    pintarCarpeta();
    const g = D.misDefecto();
    $('#estadoDef').innerHTML = g
      ? `Guardados el <b>${esc(g.guardadoEn ? D.fechaCorta(g.guardadoEn.slice(0, 10)) : 'alguna vez')}</b>. `
        + '«Volver a mis valores» regresa a esa configuración.'
      : 'Todavía no has guardado ninguno: «Volver a mis valores» te deja los de fábrica.';
    $('#btnVolverDef').disabled = !g;
    const copias = D.copiasParams();
    $('#selCopiaParam').innerHTML = copias.length
      ? copias.map((c, i) => `<option value="${i}">${esc(cuandoCopia(c.en))}${c.nota ? ` (${esc(c.nota)})` : ''}</option>`).join('')
      : '<option value="">Todavía no hay copias</option>';
    $('#btnVolverCopia').disabled = !copias.length;
    pintarMatriz();
    pintarLector();
    pintarFeriados();
    pintarBolsaClaves();
    pintarBolsaFuentes();
    pintarBolsaMargen();
    pintarPresentaciones();
    pintarBolsaFijos();
    pintarTraslado();
    const bd = D.estado.params.bolsaDomingo;
    $('#chkBolsaDom').checked = bd.activo !== false;
    $('#inBolsaDomPlanta').value = bd.planta;
    $('#inBolsaDomSem').value = bd.semanas;
  }

  /* Las letras de los días, con lunes = 0 como todo el app. */
  const LETRA_DIA = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const NOMBRE_DIA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

  /* Las claves que se cuentan a mano y pueden llevar cantidad fija por día.
     Son las de la hoja que no salen del reparto: los manuales y el 12MU1. */
  function clavesFijables() {
    return window.Bolsa.EXTRAS.filter((e) => e.tipo === 'manual');
  }

  const REGLAS_TRAS = [
    ['conteo', 'El conteo no cubre la venta'],
    ['produccionAyer', 'Se produjo el día anterior'],
    ['siempre', 'Todos los días'],
  ];

  /** Las dos tablas del traslado: qué baja y en qué camión cabe. */
  function pintarTraslado() {
    const cont = $('#trasClaves');
    if (!cont) return;
    const t = D.estado.params.traslado || { claves: {}, camiones: [] };
    $('#chkTrasArrastre').checked = t.arrastre !== false;
    $('#inTrasCarga').value = t.carga === 'orden' ? 'orden' : 'completos';

    const claves = Object.keys(t.claves || {})
      .sort((a, b) => Number(!!t.claves[b].viaja) - Number(!!t.claves[a].viaja) || a.localeCompare(b));
    cont.innerHTML = `<div class="tablabox"><table>
      <thead><tr><th class="l">Clave</th><th>Baja</th><th>Empacado</th>
        <th style="width:110px">Uni × parrilla</th>
        <th class="l">Regla</th><th class="l" style="width:100%"></th></tr></thead>
      <tbody>${claves.map((c) => {
        const k = t.claves[c];
        const alias = (D.fichaPorClave(c) || {}).alias;
        const uxb = window.Traslado.uxbDe(c), bxp = window.Traslado.bxpDe(c);
        const cabe = k.empacado ? bxp * uxb : (k.uxp || 0);
        return `<tr>
          <td class="l clave">${esc(c)}${alias && alias !== c ? `<span class="mini">${esc(alias)}</span>` : ''}</td>
          <td><label class="sw"><input type="checkbox" data-trv="${esc(c)}" ${k.viaja ? 'checked' : ''}
            aria-label="${esc(c)} baja a Zona 2"></label></td>
          <td><label class="sw"><input type="checkbox" data-tre="${esc(c)}" ${k.empacado ? 'checked' : ''}
            aria-label="${esc(c)} baja ya empacado"></label></td>
          <td><input class="inqq${k.empacado ? ' na' : ''}" inputmode="numeric" data-tru="${esc(c)}"
            ${k.empacado ? 'disabled tabindex="-1"' : ''} value="${k.uxp || ''}"
            placeholder="—" aria-label="Unidades sin empacar por parrilla de ${esc(c)}"></td>
          <td class="l"><select data-trr="${esc(c)}" aria-label="Regla de ${esc(c)}">
            ${REGLAS_TRAS.map(([id, n]) =>
              `<option value="${id}" ${k.regla === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}
          </select></td>
          <td class="l dim">${!k.viaja ? 'no baja'
            : (k.empacado
              ? (bxp ? `${n0(bxp)} bolsas por parrilla, del catálogo = ${n0(cabe)} unidades`
                     : 'el catálogo no dice bolsas por parrilla')
              : (cabe ? `${n0(cabe)} unidades sueltas por parrilla` : 'falta el dato de parrilla'))}</td>
        </tr>`;
      }).join('')}</tbody></table></div>`;

    $('#trasCamiones').innerHTML = `<div class="tablabox"><table>
      <thead><tr><th class="l">Camión</th><th style="width:90px">Total</th>
        <th style="width:90px">Arrastre</th><th>Producto</th><th class="l">Días</th></tr></thead>
      <tbody>${(t.camiones || []).map((c, i) => {
        const neto = Math.max(0, (c.total || 0) - (t.arrastre !== false ? (c.arrastre || 0) : 0));
        return `<tr>
          <td class="l clave">${esc(c.id)}</td>
          <td><input class="inqq" inputmode="numeric" data-trct="${i}" value="${c.total || ''}"
            aria-label="Parrillas totales del ${esc(c.id)}"></td>
          <td><input class="inqq" inputmode="numeric" data-trca="${i}" value="${c.arrastre || ''}"
            aria-label="Parrillas de arrastre del ${esc(c.id)}"></td>
          <td class="num"><b>${n0(neto)}</b></td>
          <td class="l"><div class="fila diasf">${LETRA_DIA.map((l, j) => `<label class="sw diaf">
            <input type="checkbox" data-trcd="${i}" value="${j}" ${(c.dias || []).includes(j) ? 'checked' : ''}
              aria-label="${NOMBRE_DIA[j]} del ${esc(c.id)}"> ${l}</label>`).join('')}</div></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }

  /** Cantidad fija por día de la semana para las claves de cálculo manual. */
  function pintarBolsaFijos() {
    const cont = $('#bolsaFijos');
    if (!cont) return;
    const fijos = D.estado.params.bolsaFijos || {};
    const filas = clavesFijables().map((e) => {
      const f = fijos[e.id] || {};
      const dias = Array.isArray(f.dias) ? f.dias : [];
      const toques = LETRA_DIA.map((l, i) => `<label class="sw diaf">
          <input type="checkbox" data-fdia="${esc(e.id)}" value="${i}" ${dias.includes(i) ? 'checked' : ''}
            aria-label="${NOMBRE_DIA[i]} de ${esc(e.nombre)}"> ${l}</label>`).join('');
      return `<tr><td class="l clave">${esc(e.nombre)}</td>
        <td class="l"><div class="fila diasf">${toques}</div></td>
        <td><input class="inqq" inputmode="numeric" data-fcant="${esc(e.id)}"
          value="${f.cantidad || ''}" placeholder="—"
          aria-label="Cantidad fija de ${esc(e.nombre)}"></td>
        <td class="l dim">${dias.length && f.cantidad
          ? `${n0(f.cantidad)} los ${dias.map((i) => NOMBRE_DIA[i]).join(' y ')}`
          : 'sin cantidad fija'}</td></tr>`;
    }).join('');
    cont.innerHTML = `<div class="tablabox"><table>
      <thead><tr><th class="l">Clave</th><th class="l">Días</th>
        <th style="width:110px">A imprimir</th><th class="l" style="width:100%"></th></tr></thead>
      <tbody>${filas}</tbody></table></div>`;
  }

  /* De dónde salen los quintales de cada clave en la hoja de bolsa: turno por
     turno, a qué cubeta van y de cuál de los dos días se leen. */
  function pintarBolsaFuentes() {
    const cont = $('#bolsaFuentes');
    if (!cont) return;
    const P = D.estado.params;
    const B = window.Bolsa;
    const ETIQ = { '': '—', AM: 'AM', PM: 'PM' };
    const DIA = { hoy: 'día a producir', ayer: 'día anterior' };
    const filas = D.productos().filter((p) => p.activo !== false).map((p) => {
      const turnos = B.turnosDeClave(p.clave);
      if (!turnos.length) {
        return `<tr><td class="l clave">${esc(p.alias || p.clave)}</td>
          <td class="l dim">Sin turnos: marcale una planta en Productos.</td></tr>`;
      }
      const celdas = turnos.map((t) => {
        const v = B.fuenteDe(P, p.clave, t.id);
        const sel = (dia) => `<select data-bfuente="${esc(p.clave)}" data-bturno="${esc(t.id)}"
            data-bdia="${dia}" title="${esc(t.nombre)}, ${DIA[dia]}"
            aria-label="${esc(t.nombre)} de ${esc(p.clave)}, ${DIA[dia]}">
            ${B.DESTINOS.map((o) =>
              `<option value="${o}" ${o === v[dia] ? 'selected' : ''}>${esc(ETIQ[o])}</option>`).join('')}
          </select>`;
        return `<div class="fuente${v.hoy || v.ayer ? '' : ' apagada'}">
          <span title="${esc(t.nombre)} · ${esc(D.plantaDeTurno(t.id))}">${esc(t.nombre)}</span>
          <i>hoy</i>${sel('hoy')}<i>ant</i>${sel('ayer')}</div>`;
      }).join('');
      return `<tr><td class="l clave">${esc(p.alias || p.clave)}</td>
        <td class="l"><div class="fuentes">${celdas}</div></td></tr>`;
    }).join('');
    cont.innerHTML = `<div class="tablabox"><table>
      <thead><tr><th class="l">Clave</th>
        <th class="l">Cada turno, con lo que produjo el día a producir («hoy»)
          y el día anterior («ant»)</th></tr></thead>
      <tbody>${filas}</tbody></table></div>`;
  }

  /* Las claves de Impresión de bolsa, en el mismo orden de la hoja. Las filas
     de más —las sumas, MU1 y las que se cuentan a mano— también se pueden
     quitar: también estorban. */
  /**
   * El margen por clave. Una fila por clave que lleva margen —las de MU1 y las
   * manuales quedan fuera— con sus dos valores. En blanco cae al general, y la
   * pista del campo lo dice para que se vea qué va a usar sin tener que
   * acordarse de lo que hay arriba.
   */
  /**
   * Las presentaciones, con su equivalencia contra la bolsa de la madre.
   * Son 75 de fábrica, así que lleva buscador: sin él nadie encuentra nada.
   */
  function pintarPresentaciones() {
    const cont = $('#tablaPres');
    if (!cont) return;
    const P = D.estado.params;
    const q = String(ui.buscaPres || '').trim().toLowerCase();
    const todas = D.presentacionesPorUso();
    const lista = q
      ? todas.filter((p) => `${p.cod} ${p.desc || ''} ${p.clave || ''}`.toLowerCase().includes(q))
      : todas;

    /* Las claves donde todavía se están sumando bolsas de distinto tamaño como
       si fueran iguales. Es el agujero que había, y conviene verlo arriba. */
    const flojas = D.clavesSinEquivalencia();
    $('#avisosPres').innerHTML = flojas.length
      ? `<div class="aviso warn"><h4>${flojas.length} ${flojas.length === 1
        ? 'clave suma bolsas de distinto tamaño' : 'claves suman bolsas de distinto tamaño'}</h4>
        <p>${esc(flojas.map((f) => `${f.clave} (${f.presentaciones.length} presentaciones de `
          + `${[...new Set(f.presentaciones.map((p) => p.uxb || 0))].sort((a, b) => a - b).join(', ')} unidades)`)
          .join(' · '))}.
        Mientras la clave no diga cuántas unidades lleva su bolsa, cada pedido suma bolsa por
        bolsa sin importar el empaque, que es como se contaba antes. Se arregla poniéndole
        <b>Unidades por bolsa</b> a la clave, en la tabla de productos.</p></div>`
      : '';

    $('#presCuenta').textContent = q
      ? `${lista.length} de ${todas.length}`
      : `${todas.length} presentaciones · ${todas.filter((p) => p.activa === false).length} apagadas`;

    const fila = (p) => {
      const eq = D.equivalenciaDe(p.cod);
      const madre = Number((P.prod[p.clave] || {}).uxb) || 0;
      const propia = p.eq !== '' && p.eq != null && Number(p.eq) > 0;
      return `<tr${p.activa === false ? ' class="nocuenta"' : ''}>
        <td class="l clave">${esc(p.cod)}</td>
        <td class="l">${esc(p.desc || '')}</td>
        <td class="num dim">${p.uxb ? n0(p.uxb) : ''}</td>
        <td class="num dim">${p.bxp ? n0(p.bxp) : ''}</td>
        <td class="l clave">${p.clave
          ? `${esc(p.clave)}${madre ? `<span class="mini">bolsa de ${n0(madre)}</span>` : ''}`
          : '<span class="mini">sólo se captura</span>'}</td>
        <td class="num${eq === 1 ? ' dim' : ''}">${p.clave ? n2(eq) : ''}${
          propia ? '<span class="mini">a mano</span>' : ''}</td>
        <td><label class="sw"><input type="checkbox" data-presact="${esc(p.cod)}"
          ${p.activa === false ? '' : 'checked'} aria-label="${esc(p.cod)} activa"></label></td>
        <td><button class="btn ghost mini" type="button" data-presed="${esc(p.cod)}">Editar</button></td></tr>`;
    };
    cont.innerHTML = `<div class="tablabox"><table><thead><tr>
        <th class="l">Código</th><th class="l">Descripción</th>
        <th>Uni/bolsa</th><th>Bolsas/parr</th>
        <th class="l">Producto madre</th><th>Equivale a</th>
        <th>Activa</th><th class="l"></th></tr></thead>
      <tbody>${lista.map(fila).join('')}</tbody></table></div>`;
  }

  function pintarBolsaMargen() {
    const cont = $('#bolsaMargen');
    if (!cont) return;
    const P = D.estado.params;
    const B = window.Bolsa;
    const M = P.bolsaMargen || {};
    $('#inMargenDef').value = Number(M.def) || 0;
    $('#inMargenEst').value = Number(M.est) || 0;

    /* Una fila por clave, no por fila de la hoja: una clave que se hace en dos
       plantas comparte bolsa y comparte margen. */
    const vistas = new Set();
    const filas = B.filas(P, true).filter((f) => {
      if (!B.llevaMargen(f)) return false;
      const k = f.clave || f.id;
      if (vistas.has(k)) return false;
      vistas.add(k);
      return true;
    });
    const celda = (k, campo, v, def) => `<td><input class="inqq" inputmode="decimal"
      data-margen="${esc(k)}" data-mcampo="${campo}" value="${v === undefined ? '' : v}"
      placeholder="${n2(def)}" aria-label="Margen ${campo === 'est' ? 'de estimado' : 'normal'} de ${esc(k)}"></td>`;
    cont.innerHTML = `<div class="tablabox"><table style="max-width:560px"><thead><tr>
        <th class="l">Clave</th><th style="width:130px">Normal %</th>
        <th style="width:160px">Día de estimado %</th></tr></thead><tbody>${
      filas.map((f) => {
        const k = f.clave || f.id;
        const p = (M.por || {})[k] || {};
        return `<tr><td class="l clave">${esc(f.nombre)}</td>${
          celda(k, 'dia', p.dia, Number(M.def) || 0)}${
          celda(k, 'est', p.est, Number(M.est) || 0)}</tr>`;
      }).join('')}</tbody></table></div>`;
  }

  function pintarBolsaClaves() {
    const cont = $('#bolsaClaves');
    if (!cont) return;
    const P = D.estado.params;
    const B = window.Bolsa;
    /* Una ficha por fila de la hoja, en el orden en que salen. Una clave que
       se hace en dos plantas lleva dos fichas, porque son dos filas; la
       casilla es la misma para las dos, porque entra o sale como clave. */
    const items = B.filas(P, true).map((f) => ({
      fila: f.id,
      nombre: f.nombre,
      pprod: f.pprod || '',
      extra: f.tipo !== 'clave',
      dentro: B.filaDentro(P, f),
    }));
    const ficha = (x) => `<div class="sw rejilla" data-fila="${esc(x.fila)}">
      <span class="agarre" title="Arrastra para mover esta fila" aria-hidden="true">⠿</span>
      <input type="checkbox" data-bfila="${esc(x.fila)}" ${x.dentro ? 'checked' : ''}
        aria-label="${esc(x.nombre)} en la hoja">
      <span class="nom" title="${esc(x.nombre)}">${esc(x.nombre)}</span>
      ${x.pprod ? `<span class="pl">${esc(x.pprod)}</span>` : ''}
      ${x.extra ? '<span class="pl man">manual</span>' : ''}</div>`;
    cont.innerHTML = `<div class="rej" id="bolsaRej">${items.map(ficha).join('')}</div>`;
    const dentro = items.filter((x) => x.dentro).length;
    $('#bolsaCuenta').textContent = `${dentro} de ${items.length} filas en la hoja.`;
    arrastrarFilas($('#bolsaRej'));
  }

  /**
   * Mover las filas de la hoja de bolsa arrastrándolas. Va con eventos de
   * puntero y no con el arrastre del navegador, que en la tablet no dispara
   * con el dedo. Se agarra del asa para que la casilla siga siendo una
   * casilla; mientras se arrastra, la ficha se mete en el hueco por donde va
   * pasando, así se ve dónde va a quedar antes de soltar.
   */
  function arrastrarFilas(rej) {
    if (!rej) return;
    let ficha = null, movio = false;
    rej.querySelectorAll('.agarre').forEach((asa) => {
      asa.addEventListener('pointerdown', (e) => {
        ficha = asa.closest('.sw');
        movio = false;
        asa.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      asa.addEventListener('pointermove', (e) => {
        if (!ficha) return;
        if (!movio) { movio = true; ficha.classList.add('arrastrando'); }
        const bajo = document.elementFromPoint(e.clientX, e.clientY);
        const otra = bajo && bajo.closest ? bajo.closest('.sw.rejilla') : null;
        if (!otra || otra === ficha || otra.parentNode !== rej) return;
        const c = otra.getBoundingClientRect();
        /* Antes o después según de qué lado del centro vaya el dedo. */
        const antes = e.clientX < c.left + c.width / 2;
        rej.insertBefore(ficha, antes ? otra : otra.nextSibling);
      });
      const soltar = () => {
        if (!ficha) return;
        const movida = movio;
        ficha.classList.remove('arrastrando');
        ficha = null; movio = false;
        if (!movida) return;
        D.estado.params.bolsaOrden = [...rej.querySelectorAll('.sw.rejilla')]
          .map((x) => x.dataset.fila);
        D.guardarParams();
        pintarBolsaClaves();
        pintarBolsa();
        aviso('Orden guardado.');
      };
      asa.addEventListener('pointerup', soltar);
      asa.addEventListener('pointercancel', soltar);
    });
  }

  // ---------- feriados ----------
  /* Una tabla por feriado: filas = planta (y las de empaque) partidas en AM y
     PM, columnas = los días de la ventana. Es la misma hoja que se manda por
     WhatsApp, por eso se dibuja así y no como una lista de fechas. */
  function pintarFeriados() {
    const P = D.estado.params;
    const cont = $('#feriados');
    if (!cont) return;
    const lista = (P.feriados || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (!lista.length) {
      cont.innerHTML = '<p class="dim" style="font-size:.88rem;margin:0 2px">'
        + 'No hay feriados puestos. El calendario de la semana manda solo.</p>';
      return;
    }
    cont.innerHTML = lista.map((f) => tablaFeriado(f, P)).join('');
  }

  function tablaFeriado(f, P) {
    const dias = D.diasFeriado(f);
    const i = (P.feriados || []).indexOf(f);
    const filas = [];
    D.PLANTAS.forEach((p) => {
      D.MOMENTOS.forEach((mo, k) => {
        filas.push({ rotulo: k === 0 ? p.nombre : '', mo, fila: D.filaPlanta(p.id, mo), grupo: p.id, prod: true });
      });
    });
    (P.empaque || []).forEach((e) => {
      D.MOMENTOS.forEach((mo, k) => {
        filas.push({ rotulo: k === 0 ? e.nombre : '', mo, fila: D.filaEmpaque(e.id, mo), grupo: 'EMP', prod: false });
      });
    });
    const cuerpo = filas.map((r) => `<tr${r.prod ? '' : ' class="emp"'}>
      <td class="l">${esc(r.rotulo)}</td><td class="l mom">${r.mo}</td>
      ${dias.map((iso) => {
        const v = (f.dias[iso] || {})[r.fila] || 'SI';
        const e = D.ESTADOS.find((x) => x.id === v) || D.ESTADOS[0];
        return `<td><button type="button" class="celfer ${v.toLowerCase()}"
          data-fer="${i}" data-dia="${iso}" data-cel="${esc(r.fila)}"
          title="Tócala para cambiarla">${esc(e.nombre)}</button></td>`;
      }).join('')}</tr>`).join('');
    return `<div class="card fercard" style="margin-bottom:12px;padding:0;overflow:hidden">
      <div style="display:flex;gap:10px;align-items:baseline;padding:11px 14px;flex-wrap:wrap">
        <h3 style="margin:0;font-size:.95rem">${esc(f.nombre)}</h3>
        <span class="chip vida">${esc(D.fechaCorta(f.fecha))}</span>
        <span class="dim" style="font-size:.84rem;margin-left:auto">
          <button class="btn ghost mini" type="button" data-ferimg="${i}">Compartir imagen</button>
          <button class="btn sec mini" type="button" data-ferdel="${i}">Quitar</button></span>
      </div>
      <div class="tablabox" style="border:0;border-top:1px solid var(--line);border-radius:0">
        <table class="tfer"><thead><tr><th class="l">Planta</th><th></th>
          ${dias.map((iso) => `<th${iso === f.fecha ? ' class="hoyfer"' : ''}>${esc(D.nombreDia(iso))}
            <span class="sub2">${esc(D.fechaCorta(iso))}</span></th>`).join('')}
        </tr></thead><tbody>${cuerpo}</tbody></table>
      </div></div>`;
  }

  /**
   * La tabla del feriado como imagen, para mandarla por WhatsApp. Es el mismo
   * dibujo que el resumen del día: así los dos mensajes que recibe el equipo
   * se ven como del mismo lugar.
   */
  async function compartirFeriado(f) {
    if (!f) return;
    const R = window.Resumen, P = D.estado.params, COL = R.COL;
    const dias = D.diasFeriado(f);
    const AN_ROT = 108, AN_MO = 34, AN_DIA = 96;
    const H_TIT = 30, H_CAB = 34, H_FILA = 24;
    const filas = [];
    D.PLANTAS.forEach((p) => D.MOMENTOS.forEach((mo, k) => filas.push({
      rotulo: k === 0 ? p.nombre.toUpperCase() : '', mo, fila: D.filaPlanta(p.id, mo), prod: true,
      primera: k === 0,
    })));
    (P.empaque || []).forEach((e) => D.MOMENTOS.forEach((mo, k) => filas.push({
      rotulo: k === 0 ? e.nombre.toUpperCase() : '', mo, fila: D.filaEmpaque(e.id, mo), prod: false,
      primera: k === 0,
    })));

    const an = AN_ROT + AN_MO + dias.length * AN_DIA;
    const al = H_TIT + H_CAB + filas.length * H_FILA;
    const { cv, g } = R.lienzo(an, al);

    R.celda(g, 0, 0, an, H_TIT, {
      fondo: COL.naranja, texto: `${f.nombre.toUpperCase()}  ${D.fechaCorta(f.fecha)}`,
      color: COL.blanco, fuente: 'bold 14px system-ui, sans-serif', borde: COL.naranja,
    });
    let y = H_TIT;
    R.celda(g, 0, y, AN_ROT + AN_MO, H_CAB, { fondo: COL.verde, borde: COL.verde });
    dias.forEach((iso, i) => {
      const x = AN_ROT + AN_MO + i * AN_DIA;
      const esFer = iso === f.fecha;
      R.celda(g, x, y, AN_DIA, H_CAB, {
        fondo: esFer ? COL.naranja : COL.verde, borde: esFer ? COL.naranja : COL.verde,
      });
      g.fillStyle = COL.blanco;
      g.textAlign = 'center';
      g.font = 'bold 11px system-ui, sans-serif';
      g.fillText(D.nombreDia(iso), x + AN_DIA / 2, y + 12);
      g.font = '10px system-ui, sans-serif';
      g.fillText(D.fechaCorta(iso), x + AN_DIA / 2, y + 24);
    });
    y += H_CAB;

    filas.forEach((r) => {
      const fondoRot = r.prod ? COL.verdeSuave : COL.gris;
      R.celda(g, 0, y, AN_ROT, H_FILA, {
        fondo: fondoRot, texto: r.rotulo, alinear: 'left',
        fuente: r.primera ? 'bold 11px system-ui, sans-serif' : '11px system-ui, sans-serif',
      });
      R.celda(g, AN_ROT, y, AN_MO, H_FILA, {
        fondo: fondoRot, texto: r.mo, fuente: '10px system-ui, sans-serif', color: COL.grisTexto,
      });
      dias.forEach((iso, i) => {
        const v = (f.dias[iso] || {})[r.fila] || 'SI';
        const e = D.ESTADOS.find((x) => x.id === v) || D.ESTADOS[0];
        R.celda(g, AN_ROT + AN_MO + i * AN_DIA, y, AN_DIA, H_FILA, {
          texto: e.nombre, fondo: COL.blanco,
          color: v === 'NO' ? COL.naranja : (v === 'X' ? COL.grisTexto : COL.tinta),
          fuente: v === 'NO' ? 'bold 11px system-ui, sans-serif' : '11px system-ui, sans-serif',
        });
      });
      y += H_FILA;
    });

    const base = /feriado/i.test(f.nombre) ? f.nombre : `Feriado ${f.nombre}`;
    const nombre = `${base} ${String(f.fecha).replace(/-/g, '_')}.png`;
    const res = await R.compartir(await R.aBlob(cv), nombre, 'Feriado');
    aviso(res === 'compartido' ? 'Imagen compartida.'
      : (res === 'cancelado' ? 'Cancelado.' : 'Imagen descargada.'));
  }

  /** Tabla 7x7: fila = día de cálculo, columna = día de venta. */
  function pintarMatriz() {
    const P = D.estado.params;
    const fam = ui.famMatriz || '';
    const propia = fam ? D.matrizValida(P.cobertura.familias[fam]) : true;
    $('#cpPropia').hidden = !fam;
    $('#chkPropia').checked = propia;

    const m = fam
      ? (propia ? P.cobertura.familias[fam] : (P.cobertura.general || C.matrizDesdeCalendario(P, plantasDeFamilia(fam))))
      : (P.cobertura.general || C.matrizDesdeCalendario(P));
    const editable = !fam || propia;

    const filas = D.DIAS.map((dia, i) => `<tr>
      <td class="l clave">${esc(dia)}</td>
      ${D.DIAS.map((dv, j) => `<td style="text-align:center">
        <input type="checkbox" data-mx="${i}" data-my="${j}" ${m[i][j] ? 'checked' : ''}
          ${editable ? '' : 'disabled'} aria-label="${esc(dia)} cubre ${esc(dv)}"
          style="${i === j ? 'outline:2px solid var(--line-2);outline-offset:2px' : ''}"></td>`).join('')}
      <td class="num dim">${D.DIAS.filter((_, j) => m[i][j]).length} d</td></tr>`).join('');

    $('#matrizCont').innerHTML = `
      ${P.horizonteModo !== 'tabla'
        ? '<div class="aviso warn"><h4>Esta tabla no se está usando</h4><p>Arriba, en <b>Modo</b>, hay que elegir «Según la tabla de días». Al marcar algo aquí se cambia solo.</p></div>'
        : ''}
      ${fam && !propia ? '<div class="aviso"><p>Esta familia sigue la tabla general. Marca «Tabla propia» para darle sus propios días.</p></div>' : ''}
      <div class="tablabox"><table><thead><tr>
        <th class="l">Día del cálculo</th>
        ${D.DIAS.map((d) => `<th>${esc(d.slice(0, 3))}</th>`).join('')}
        <th>Días</th></tr></thead><tbody>${filas}</tbody></table></div>
      <p class="dim" style="font-size:.84rem;margin:9px 2px">
        El recuadro marcado en cada fila es el mismo día del cálculo. Marcarlo cuenta la venta de hoy,
        que ya se restó en el teórico PM, así que funciona como un día extra de colchón.</p>`;
  }

  /** Resumen de cómo va la sincronización. */
  function pintarSync() {
    const S = window.Sync;
    avisoCentro();
    if (!$('#estadoSync')) return;
    const u = S.ultima();
    const n = S.escrituras();
    const partes = [];
    if (!S.activo()) {
      partes.push(ui.syncHay === false
        ? 'Este despliegue no trae el módulo de sincronización. Hace falta publicarlo en Vercel con un almacén Blob; los pasos están en SINCRONIZAR.md.'
        : 'Apagada. Enciéndela y escribe la misma clave en los dos equipos.');
    } else {
      partes.push(u ? `Última vez: <b>${esc(D.fechaHora(u))}</b>.` : 'Todavía no se ha sincronizado.');
      partes.push(`${n} de 2,000 guardados este mes.`);
      if (n >= S.TOPE_AVISO) partes.push('<b class="neg">Vas cerca del límite del plan gratis.</b>');
    }
    const off = S.apagadas();
    if (off.length) {
      partes.push(`Sin sincronizar desde este equipo: <b>${esc(off.map((p) => p.nombre).join(', '))}</b>.`);
    }
    $('#estadoSync').innerHTML = partes.join(' ');
    const b = $('#btnSync');
    if (b) b.hidden = !S.activo();

    const cont = $('#syncPartes');
    if (cont) {
      const on = S.partes();
      cont.innerHTML = `<div class="rej">${S.PARTES.map((p) => `
        <label class="sw rejilla" title="${esc(p.detalle)}">
          <input type="checkbox" data-sparte="${esc(p.id)}" ${on[p.id] ? 'checked' : ''}>
          <span class="nom">${esc(p.nombre)}</span></label>`).join('')}</div>
        <p class="dim" style="font-size:.8rem;margin:8px 2px 0">
          ${S.PARTES.map((p) => `<b>${esc(p.nombre)}</b>: ${esc(p.detalle)}`).join(' · ')}</p>`;
    }
  }

  // ================= TECLADO EN LAS TABLAS =================
  /* Llenar una hoja es moverse por la cuadrícula, no por el orden de la
     página. Sin esto, el Tab del navegador se sale de la tabla al primer botón
     que encuentra —sincronizar, guardar el día— y hay que volver con el dedo.

     Enter y las flechas bajan y suben por la misma columna; al llegar al final
     siguen en la columna de al lado, como una hoja de cálculo. Tab y Shift+Tab
     van por el orden de la tabla, de izquierda a derecha y luego a la fila de
     abajo, y dan la vuelta al llegar al final en vez de soltar el foco. Escape
     suelta el foco, que es la salida cuando se quiere ir a los botones. */

  /** Una firma estable del campo, para volver a encontrarlo tras el repintado. */
  function firmaCampo(el) {
    const d = el.dataset || {};
    const ks = Object.keys(d).filter((k) => d[k] !== '' && d[k] != null).sort();
    if (!ks.length) return null;
    return ks.map((k) => {
      const attr = 'data-' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      return `[${attr}="${CSS.escape(String(d[k]))}"]`;
    }).join('');
  }

  /* Casillas donde se escribe: las de QQ y cualquier otra de texto o número dentro de una tabla
     (inventario, bolsa, cálculos, pedidos…). Los cheques, fechas y botones no cuentan. */
  const esCampo = (x) => x && x.matches && x.matches('input') && !x.disabled && !x.readOnly
    && !/^(checkbox|radio|button|submit|file|date|time|color|range)$/i.test(x.type) && !!x.closest('td');
  const camposDe = (tabla) => [...tabla.querySelectorAll('input')]
    .filter((x) => esCampo(x) && x.closest('table') === tabla && x.offsetParent !== null);
  /** El de la izquierda o derecha en la misma fila. */
  function vecinoFila(el, paso) {
    const fila = el.closest('tr'); if (!fila) return null;
    const ins = [...fila.querySelectorAll('input')].filter((x) => esCampo(x) && x.offsetParent !== null);
    return ins[ins.indexOf(el) + paso] || null;
  }

  /** El de al lado en el orden de la tabla, dando la vuelta. */
  function vecinoOrden(tabla, el, paso) {
    const todos = camposDe(tabla);
    const i = todos.indexOf(el);
    if (i < 0 || todos.length < 2) return null;
    return todos[(i + paso + todos.length) % todos.length];
  }

  /** El de arriba o abajo en la misma columna; al final, la columna siguiente. */
  function vecinoColumna(tabla, el, paso) {
    const celda = el.closest('td');
    if (!celda) return vecinoOrden(tabla, el, paso);
    const col = celda.cellIndex;
    const enCol = camposDe(tabla).filter((x) => {
      const c = x.closest('td');
      return c && c.cellIndex === col;
    });
    const i = enCol.indexOf(el);
    if (i < 0) return vecinoOrden(tabla, el, paso);
    const n = enCol[i + paso];
    if (n) return n;
    /* Se acabó la columna: se sigue por la de al lado, arriba o abajo según
       hacia dónde se venía. */
    const todos = camposDe(tabla);
    const cols = [...new Set(todos.map((x) => {
      const c = x.closest('td');
      return c ? c.cellIndex : -1;
    }))].sort((a, b) => a - b);
    const ic = cols.indexOf(col);
    const sigCol = cols[ic + (paso > 0 ? 1 : -1)];
    if (sigCol === undefined) return null;
    const enSig = todos.filter((x) => {
      const c = x.closest('td');
      return c && c.cellIndex === sigCol;
    });
    return paso > 0 ? enSig[0] : enSig[enSig.length - 1];
  }

  /**
   * Mueve el foco. El valor se guarda al salir del campo y eso vuelve a pintar
   * la tabla, así que el destino se identifica antes y se busca otra vez
   * después del repintado.
   */
  function saltarA(destino) {
    const tabla = destino.closest('table');
    const firma = firmaCampo(destino);
    const col = destino.closest('td') ? destino.closest('td').cellIndex : -1;
    const fila = destino.closest('tr') ? destino.closest('tr').rowIndex : -1;
    const panel = destino.closest('.panel') || document;
    const idTabla = tabla && tabla.closest('[id]') ? tabla.closest('[id]').id : '';
    setTimeout(() => {
      let n = null;
      const dentro = (idTabla ? document.getElementById(idTabla) : panel) || panel;
      if (firma) n = dentro.querySelector((destino.matches('input.inqq') ? 'input.inqq' : 'input') + firma);
      if (!n) { const sel = selectorDe(destino); if (sel) { try { n = dentro.querySelector(sel); } catch (_) {} } }
      if (!n && destino.isConnected) n = destino;
      if (!n && idTabla && fila >= 0 && col >= 0) {
        const t2 = document.getElementById(idTabla);
        const t3 = t2 && (t2.tagName === 'TABLE' ? t2 : t2.querySelector('table'));
        const f = t3 && t3.rows[fila];
        const c = f && f.cells[col];
        n = c && [...c.querySelectorAll('input')].find(esCampo);
      }
      if (n) { n.focus(); if (n.select) n.select(); }
    }, 0);
  }

  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!esCampo(el) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (el.closest('#calc,.tflot')) return;
    if (e.key === 'Escape') { el.blur(); return; }
    const tabla = el.closest('table');
    if (!tabla) return;
    let destino = null;
    if (e.key === 'Enter') destino = vecinoColumna(tabla, el, e.shiftKey ? -1 : 1);
    else if (e.key === 'ArrowDown') destino = vecinoColumna(tabla, el, 1);
    else if (e.key === 'ArrowUp') destino = vecinoColumna(tabla, el, -1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      /* ← → mueven de casilla cuando el cursor ya está al principio o al final (o todo seleccionado);
         si no, mueven el cursor dentro del número, como siempre. */
      let a = null, b = null; const largo = String(el.value).length;
      try { a = el.selectionStart; b = el.selectionEnd; } catch (_) {}
      const libre = a == null || (a === 0 && b === largo);
      if (e.key === 'ArrowRight' && (libre || b === largo)) destino = vecinoFila(el, 1);
      else if (e.key === 'ArrowLeft' && (libre || a === 0)) destino = vecinoFila(el, -1);
      else return;
      if (!destino) return;
    }
    else if (e.key === 'Tab' && el.matches('input.inqq')) destino = vecinoOrden(tabla, el, e.shiftKey ? -1 : 1);
    else return;
    /* Se acabó la tabla (p. ej. las tarjetas de Cálculos, una tabla por tarjeta): sigue en la casilla
       de la tabla siguiente o anterior de la misma pestaña. */
    if (!destino && /^(Enter|ArrowDown|ArrowUp)$/.test(e.key)) {
      const paso = e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1;
      const panel = el.closest('.panel') || document;
      const todos = [...panel.querySelectorAll('td input')].filter((x) => esCampo(x) && x.offsetParent !== null);
      const i = todos.indexOf(el);
      for (let k = i + paso; k >= 0 && k < todos.length; k += paso) { if (todos[k].closest('table') !== tabla) { destino = todos[k]; break; } }
    }
    e.preventDefault();
    if (!destino || destino === el) return;
    el.blur();
    saltarA(destino);
  });

  /** Una pasada de sincronización, con los avisos que correspondan. */
  async function sincronizar(manual, eleccion) {
    const S = window.Sync;
    if (!S.activo()) { if (manual) aviso('La sincronización está apagada. Enciéndela en Parámetros.', 'err'); return; }
    if (manual) espera(true, 'Sincronizando…');
    try {
      const r = await S.sincronizar({ manual, eleccion: eleccion || null });
      if (!r.ok) { if (manual) aviso('No se sincronizó: ' + r.motivo, 'err'); return; }

      /* Lo que llegó del otro equipo puede traer entregados viejos: se
         archivan acá también, para que no vuelvan a entrar por la puerta de
         atrás en cada sincronización. */
      D.archivarPedidos();
      refrescarTodo();

      /* Quedaron cosas sin decidir: lo claro ya se aplicó, pero no se sube
         nada hasta que él diga con cuál se queda. */
      if (r.pendiente === 'eleccion') {
        const traido = r.traidos.length ? ` Se trajeron ${r.traidos.length} cosas que no tenían duda.` : '';
        if (!manual) {
          aviso((r.total === 1
            ? 'Hay algo distinto entre los dos equipos.'
            : `Hay ${r.total} cosas distintas entre los dos equipos.`)
            + traido + ' Toca Sincronizar para resolverlo.');
          pintarSync();
          return;
        }
        espera(false);
        /* Tres caminos de verdad: no hacer nada, mandar lo de aquí, o traer lo
           del servidor. Antes «Cancelar» no cancelaba: traía lo del otro
           equipo sin decirlo, que es lo contrario de lo que dice el botón. */
        const q = await preguntar('Estos dos equipos nunca se habían comparado',
          `<p>Hay <b>${r.total}</b> ${r.total === 1 ? 'cosa que está distinta' : 'cosas que están distintas'} aquí y allá,
             y no hay manera de saber cuál es la buena.</p>
           <p class="dim">${esc(r.indecisos.slice(0, 14).join(' · '))}${r.indecisos.length > 14 ? ' …' : ''}</p>
           <p>Lo demás ya quedó igual en los dos. La decisión es sólo para lo de arriba:
             lo que está en un solo lado se conserva de cualquier manera.</p>`,
          'Lo de este equipo', 'Lo del otro equipo');
        /* Cancelar es cancelar: no sube, no baja, no toca nada. */
        if (q === false) { if (manual) aviso('Sin cambios: no se sincronizó.'); return; }
        return sincronizar(manual, q === 'otro' ? 'remoto' : 'local');
      }

      if (r.baseOk === false) {
        aviso('Se sincronizó, pero no cupo la memoria de la comparación en este equipo. '
          + 'Exporta el historial y borra días viejos, o la próxima vez volverá a preguntar.', 'err');
      }

      const t = [];
      if (r.traidos.length) t.push(`${r.traidos.length} de la otra`);
      if (r.subido) t.push('subido');
      if (r.conflictos.length) t.push(`${r.conflictos.length} en conflicto`);
      if (manual || r.traidos.length || r.conflictos.length) {
        aviso(t.length ? `Sincronizado: ${t.join(', ')}.` : 'Sincronizado, no había nada nuevo.');
      }
      if (r.conflictos.length) {
        preguntar('Se cambió lo mismo en los dos equipos',
          `<p>Quedó lo de <b>este</b> equipo en: ${esc(r.conflictos.join(', '))}.</p>
           <p>Si lo bueno era lo de la otra, cámbialo ahí y vuelve a sincronizar.</p>`, 'Entendido');
      }
    } catch (err) {
      if (manual) aviso('No se sincronizó: ' + err.message, 'err');
      else console.warn('sync', err);
    } finally { if (manual) espera(false); }
  }

  /** Vuelve a pintar todo lo que pudo cambiar al traer datos de la otra. */
  function refrescarTodo() {
    pintarProduccion(); pintarInventario(); pintarPedidos(); pintarHistorial(); pintarPromedios();
    /* La hoja de Cálculos también viaja: hay que volver a pintarla para no
       dejar en pantalla lo que la mezcla acaba de cambiar. */
    pintarSecundarios(); pintarBolsa();
    if (ui.tab === 'param') pintarParametros(); else pintarSync();
  }

  /** La carpeta fija, en Parámetros. */
  async function pintarCarpeta() {
    if (!$('#carpFila')) return;
    const A = window.Archivo;
    /* Primero lo que no depende de leer nada, para que la tarjeta nunca quede
       en blanco; después se corrige con lo que de verdad hay guardado. */
    $('#carpFila').innerHTML = '<span class="dim">Revisando la carpeta…</span>';
    $('#carpNota').innerHTML = '';
    let c = null;
    try { c = await A.carpeta(); } catch (_) { c = { trabada: true }; }
    if (c && c.trabada) {
      $('#carpFila').innerHTML = '<span class="dim" style="color:var(--rojo,#e5484d)">No pude leer la '
        + 'carpeta guardada. Los PDF van a Descargas hasta que la quites y la vuelvas a elegir.</span>'
        + '<button class="btn sec mini" type="button" id="btnCarpQuitar">Quitar</button>'
        + '<button class="btn ghost mini" type="button" id="btnCarpCambiar">Elegir de nuevo</button>';
    } else $('#carpFila').innerHTML = c
      ? `<span class="dim">Carpeta elegida: <b>${esc(c.nombre)}</b></span>
         <button class="btn sec mini" type="button" id="btnCarpCambiar">Cambiar</button>
         <button class="btn sec mini" type="button" id="btnCarpQuitar">Quitar</button>`
      : (A.haySoporte()
        ? '<span class="dim">Ahora van a Descargas.</span>'
          + '<button class="btn ghost mini" type="button" id="btnCarpCambiar">Elegir una carpeta fija</button>'
        : '<span class="dim">Van a Descargas.</span>');
    $('#carpNota').innerHTML = A.haySoporte()
      ? 'Al elegir una carpeta, los archivos caen directo ahí sin pasar por Descargas. '
        + 'Chrome pide confirmar el permiso una vez cada vez que lo reabres.'
      : 'Elegir carpeta sólo se puede en Chrome o Edge de computadora. En la tablet siempre van a '
        + 'Descargas o al menú de compartir.';
  }

  function pintarLector() {
    const F = window.Lector, m = F.cfg('modo', '');
    $('#modoLlave').checked = m === 'llave';
    $('#modoServidor').checked = m === 'servidor';
    $('#cpKey').hidden = m !== 'llave';
    $('#cpUrl').hidden = m !== 'servidor';
    $('#inKey').value = F.cfg('key');
    $('#inUrl').value = F.cfg('url');
    $('#inModelo').value = F.cfg('modelo', F.MODELO);
    $('#estadoLector').textContent = m === 'llave'
      ? (F.cfg('key') ? 'Listo: llave en este dispositivo.' : 'Falta pegar la llave.')
      : m === 'servidor'
        ? (F.cfg('url') ? 'Listo: ' + F.cfg('url') : 'Falta la dirección.')
        : 'Sin configurar.';
  }

  /* Si la app se sirve desde un sitio que trae el lector incluido, lo usa sin pedir nada. */
  async function autodetectarLector() {
    if (window.Lector.cfg('modo', '')) return;
    try {
      const r = await fetch('./api/extract');
      if (!r.ok) return;
      const j = await r.json();
      if (j && j.ok) {
        window.Lector.setCfg('modo', 'servidor');
        window.Lector.setCfg('url', new URL('./api/extract', location.href).href);
      }
    } catch (_) { /* no hay lector aquí */ }
  }

  // ================= eventos =================
  /** La matriz que se está editando; la crea copiando lo que se ve si no existía. */
  function matrizDestino(crear) {
    const P = D.estado.params, fam = ui.famMatriz || '';
    const base = () => JSON.parse(JSON.stringify(
      D.matrizValida(P.cobertura.general) ? P.cobertura.general
        : C.matrizDesdeCalendario(P, fam ? plantasDeFamilia(fam) : null)));
    if (fam) {
      if (!D.matrizValida(P.cobertura.familias[fam])) {
        if (!crear) return null;
        P.cobertura.familias[fam] = base();
      }
      return P.cobertura.familias[fam];
    }
    if (!D.matrizValida(P.cobertura.general)) {
      if (!crear) return null;
      P.cobertura.general = base();
    }
    return P.cobertura.general;
  }

  /**
   * Un selector estable para volver a encontrar un campo después de repintar.
   * Las tablas del app se arman con `data-…`, así que el id y los datos juntos
   * identifican la casilla aunque el nodo sea otro.
   */
  function selectorDe(el) {
    if (!el || el === document.body || !el.tagName) return '';
    const val = (s) => String(s).replace(/(["\\])/g, '\\$1');
    if (el.id) return `#${el.id.replace(/([^\w-])/g, '\\$1')}`;
    const datos = Object.keys(el.dataset || {});
    if (!datos.length) return '';
    return el.tagName.toLowerCase() + datos.map((k) => {
      const attr = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      return `[data-${attr}="${val(el.dataset[k])}"]`;
    }).join('');
  }

  /**
   * Repinta sin que la pantalla se mueva bajo los dedos.
   *
   * Repintar cambia el HTML entero de la tabla, y con eso se iba el scroll de
   * la caja y el foco: tocar un desplegable a media tabla de «de dónde salen
   * los quintales» devolvía la vista al principio y había que volver a bajar
   * para el siguiente. Se anota dónde estaba todo antes, se repinta, y se
   * vuelve a poner. Se guardan todas las cajas de tabla, no sólo la de quien
   * disparó, porque un repintado puede tocar varias.
   */
  function sinMoverse(fn) {
    const act = document.activeElement;
    const sel = selectorDe(act);
    let desde = null, hasta = null;
    try { desde = act.selectionStart; hasta = act.selectionEnd; } catch (_) { desde = null; }
    const y = window.scrollY, x = window.scrollX;
    const cajas = [...document.querySelectorAll('.tablabox')]
      .map((c) => [c.scrollTop, c.scrollLeft]);
    /* Soltar el foco antes de repintar: si el nodo enfocado desaparece a media
       escritura del HTML, el navegador aborta el repintado entero. */
    if (sel && act && act.blur) act.blur();
    try { fn(); } finally {
      if (sel) {
        const el = document.querySelector(sel);
        if (el) {
          el.focus({ preventScroll: true });
          if (desde != null) { try { el.setSelectionRange(desde, hasta); } catch (_) { /* no es de texto */ } }
        }
      }
      /* Los scrolls al final y no antes: enfocar y poner el cursor arrastran
         la vista para dejar el campo a la vista, y deshacen lo recién puesto. */
      const nuevas = [...document.querySelectorAll('.tablabox')];
      if (nuevas.length === cajas.length) {
        nuevas.forEach((c, i) => { c.scrollTop = cajas[i][0]; c.scrollLeft = cajas[i][1]; });
      }
      window.scrollTo(x, y);
    }
  }

  function cambiosParametros(e) {
    const t = e.target, P = D.estado.params;
    const v = t.type === 'checkbox' ? t.checked : t.value.trim();
    const num = (x, d) => { const n = Number(String(x).replace(',', '.')); return Number.isFinite(n) ? n : d; };
    const d = t.dataset;

    if (t.id === 'selFam') { ui.famMatriz = t.value; pintarMatriz(); return true; }
    if (t.id === 'chkPropia') {
      const fam = ui.famMatriz || '';
      if (!fam) return true;
      if (v) matrizDestino(true); else P.cobertura.familias[fam] = null;
      D.guardarParams(); pintarMatriz(); return true;
    }
    if (d.mx != null && d.my != null) {
      const m = matrizDestino(true);
      m[+d.mx][+d.my] = v;
      P.horizonteModo = 'tabla';
      $('#inModo').value = 'tabla';
      D.guardarParams(); pintarMatriz(); return true;
    }

    let toco = true;
    if (d.calp != null) {
      const c = P.calendario[+d.calp];
      c.plantas = { ...(c.plantas || {}), [d.pid]: v };
      c.produce = D.PLANTAS.some((x) => c.plantas[x.id]);
      D.guardarParams(); pintarParametros(); return true;
    }
    if (d.cal != null) P.calendario[+d.cal].produce = v;
    else if (d.calf != null) P.calendario[+d.calf].factor = num(v, 1);
    else if (d.tope) P.turnos[d.tope].tope = Math.max(0, num(v, 0));
    else if (d.min) P.turnos[d.min].minimo = Math.max(0, num(v, 0));
    else if (d.tact) {
      P.turnos[d.tact].activo = v;
      /* Un turno que se apaga deja de repartir; al volver a encenderlo reparte
         otra vez, que es lo que se espera al prenderlo. */
      P.turnos[d.tact].reparte = v;
      D.guardarParams(); pintarParametros(); pintarProduccion(); return true;
    }
    else if (d.trep) {
      P.turnos[d.trep].reparte = v;
      D.guardarParams(); pintarParametros(); pintarProduccion(); return true;
    }
    else if (d.fvu) P.familias[d.fvu].vidaUtil = Math.max(1, num(v, 21));
    else if (d.fmd) P.familias[d.fmd].minDespacho = Math.max(0, num(v, 0));
    else if (d.fco) P.familias[d.fco].colchon = Math.max(0, num(v, 0));
    else if (d.fant) P.familias[d.fant].anticipacion = v === '' ? null : Math.max(0, Math.round(num(v, 0)));
    else if (d.prend) P.prod[d.prend].rend = Math.max(1, num(v, 1));
    else if (d.pmult) P.prod[d.pmult].mult = Math.max(0, Math.round(num(v, 0) * 100) / 100);
    else if (d.pcol) P.prod[d.pcol].colchon = v === '' ? null : Math.max(0, num(v, 0));
    else if (d.pvu) P.prod[d.pvu].vidaUtil = v === '' ? null : Math.max(1, num(v, 21));
    else if (d.bfila) {
      /* La lista guarda lo que NO entra. Puede traer la clave entera, de
         versiones anteriores, así que al volver a marcar una fila se cambia esa
         entrada por las de sus hermanas: lo que se ve marcado es lo que queda. */
      const fuera = new Set(P.bolsaFuera || []);
      const clave = d.bfila.includes('|') ? d.bfila.split('|')[0] : null;
      if (v) {
        fuera.delete(d.bfila);
        if (clave && fuera.has(clave)) {
          fuera.delete(clave);
          window.Bolsa.filas(P, true).forEach((f) => {
            if (f.tipo === 'clave' && f.clave === clave && f.id !== d.bfila) fuera.add(f.id);
          });
        }
      } else fuera.add(d.bfila);
      P.bolsaFuera = [...fuera];
      D.guardarParams(); pintarBolsaClaves(); pintarBolsa(); return true;
    }
    else if (d.pmax) P.prod[d.pmax].maxDia = v === '' ? null : Math.max(0, num(v, 0)) || null;
    else if (d.ptt) {
      const f = P.prod[d.ptt], q = v === '' ? 0 : Math.max(0, num(v, 0));
      f.topeTurno = { ...(f.topeTurno || {}) };
      if (q > 0) f.topeTurno[d.tid] = q; else delete f.topeTurno[d.tid];
    }
    else if (d.prep) {
      P.prod[d.prep].reparto = t.value === 'porcentaje' ? 'porcentaje' : 'cascada';
      D.guardarParams(); pintarParametros(); pintarProduccion(); return true;
    }
    else if (d.pact) P.prod[d.pact].activo = v;
    else if (d.ppl) {
      const f = P.prod[d.ppl];
      f.plantas = { ...f.plantas, [d.plid]: v };
      /* Sin ninguna planta el producto no se puede hacer en ningún lado: se
         deja al menos la que acaba de desmarcar para no dejarlo huérfano. */
      if (!Object.values(f.plantas).some(Boolean)) f.plantas[d.plid] = true;
      D.guardarParams(); pintarParametros(); return true;
    }
    else if (d.pcon) P.prod[d.pcon].prodEnConteo = v;
    else if (d.pniv) P.prod[d.pniv].nivelado = v;
    else if (d.tpl) { P.turnos[d.tpl].planta = t.value; D.guardarParams(); pintarParametros(); return true; }
    else if (d.sparte) {
      window.Sync.fijarParte(d.sparte, v);
      pintarSync();
      aviso(v ? `${d.sparte === 'dias' ? 'El día' : 'Esa parte'} vuelve a sincronizarse desde este equipo.`
        : 'Esa parte deja de sincronizarse desde este equipo. Se sigue guardando acá.');
      return true;
    }
    else if (d.bfuente) {
      const todo = P.bolsaFuentes || (P.bolsaFuentes = {});
      const fila = todo[d.bfuente] || (todo[d.bfuente] = {});
      /* Se parte de lo que ese turno tiene hoy —aunque sea lo de fábrica— para
         no borrar el otro día al tocar uno solo. */
      const actual = window.Bolsa.fuenteDe(P, d.bfuente, d.bturno);
      fila[d.bturno] = { ...actual, [d.bdia]: ['AM', 'PM'].includes(t.value) ? t.value : '' };
      D.guardarParams(); pintarBolsaFuentes(); pintarBolsaClaves(); pintarBolsa(); return true;
    }
    else if (t.id === 'chkTrasArrastre' || t.id === 'inTrasCarga') {
      const tr = P.traslado;
      if (t.id === 'chkTrasArrastre') tr.arrastre = v;
      else tr.carga = t.value === 'orden' ? 'orden' : 'completos';
      D.guardarParams(); pintarTraslado(); return true;
    }
    else if (d.trv || d.tru || d.trr || d.tre) {
      const c = d.trv || d.tru || d.trr || d.tre;
      const k = P.traslado.claves[c] || (P.traslado.claves[c] = { viaja: false, uxp: 0, regla: 'conteo' });
      if (d.trv) k.viaja = v;
      else if (d.tre) k.empacado = v;
      else if (d.tru) k.uxp = Math.max(0, Math.round(num(v, 0)));
      else k.regla = ['conteo', 'produccionAyer', 'siempre'].includes(t.value) ? t.value : 'conteo';
      D.guardarParams(); pintarTraslado(); return true;
    }
    else if (d.trct || d.trca || d.trcd) {
      const i = Number(d.trct ?? d.trca ?? d.trcd);
      const cam = (P.traslado.camiones || [])[i];
      if (!cam) return true;
      if (d.trct) cam.total = Math.max(0, Math.round(num(v, 0)));
      else if (d.trca) cam.arrastre = Math.max(0, Math.round(num(v, 0)));
      else {
        const j = Number(t.value);
        const otros = (cam.dias || []).filter((x) => x !== j);
        cam.dias = (t.checked ? [...otros, j] : otros).sort((a, b) => a - b);
      }
      D.guardarParams(); pintarTraslado(); return true;
    }
    else if (d.fdia || d.fcant) {
      const id = d.fdia || d.fcant;
      const todo = P.bolsaFijos || (P.bolsaFijos = {});
      const f = todo[id] || (todo[id] = { dias: [], cantidad: 0 });
      if (d.fdia) {
        const i = Number(t.value);
        const otros = (f.dias || []).filter((x) => x !== i);
        f.dias = (t.checked ? [...otros, i] : otros).sort((a, b) => a - b);
      } else {
        f.cantidad = Math.max(0, Math.round(num(v, 0)));
      }
      /* Se guarda a medias —primero los días, después la cantidad— y sólo
         llena hace algo; vacía del todo, se borra. */
      if (!f.dias.length && !f.cantidad) delete todo[id];
      D.guardarParams(); pintarBolsaFijos(); pintarBolsa(); return true;
    }
    else if (d.tmom) {
      P.turnos[d.tmom].momento = t.value === 'PM' ? 'PM' : 'AM';
      D.guardarParams(); pintarParametros(); pintarProduccion(); return true;
    }
    else if (d.dact != null) { P.diferenciados[+d.dact].activo = v; D.guardarParams(); return true; }
    else if (d.dpc != null) { P.diferenciados[+d.dpc].partes[+d.j].clave = String(t.value).trim().toUpperCase(); }
    else if (d.dpm != null) { P.diferenciados[+d.dpm].partes[+d.j].mult = num(v, 0); }
    else if (d.dpd != null) { P.diferenciados[+d.dpd].partes[+d.j].div = num(v, 1) || 1; }
    else if (d.pt) {
      const lista = P.prod[d.pt].turnos || [];
      P.prod[d.pt].turnos = v ? [...new Set([...lista, d.tid])].sort(
        (a, b) => D.TURNOS.findIndex((x) => x.id === a) - D.TURNOS.findIndex((x) => x.id === b))
        : lista.filter((x) => x !== d.tid);
    } else toco = false;
    if (toco) { D.guardarParams(); if (['fvu', 'fmd', 'fco', 'fant', 'pcol', 'pvu', 'pt'].some((k) => d[k])) pintarParametros(); }
    return toco;
  }

  function enlazar() {
    /* Un solo toque deja la casilla lista para escribir encima, en toda la
       app: se selecciona lo que haya en vez de dejar el cursor en medio del
       número. El Tab sigue el orden de la tabla, que es el natural. */
    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t.matches && t.matches('input.inqq') && !t.disabled) {
        try { t.select(); } catch (_) { /* algunos tipos no se seleccionan */ }
      }
    });
    // pestañas
    const paneles = { prod: '#pProd', inv: '#pInv', ped: '#pPed', bolsa: '#pBolsa',
      sec: '#pSec', hist: '#pHist', prom: '#pProm', param: '#pParam' };
    const tabs = { prod: '#tabProd', inv: '#tabInv', ped: '#tabPed', bolsa: '#tabBolsa',
      sec: '#tabSec', hist: '#tabHist', prom: '#tabProm', param: '#tabParam' };
    window.irA = (k) => {
      ui.tab = k; ui.visita = (ui.visita || 0) + 1;
      pintarDiaTrab();
      Object.keys(paneles).forEach((x) => {
        $(paneles[x]).hidden = x !== k;
        $(tabs[x]).setAttribute('aria-selected', String(x === k));
      });
      try { localStorage.setItem('panprod_tab', k); } catch (_) {}
      /* La calculadora sólo asoma donde se captura; en Historial o Parámetros
         no hay nada que sumar y sólo taparía la pantalla. */
      $('#btnCalc').hidden = !TABS_CALC.includes(k);
      if ($('#btnCalc').hidden) calcCerrar();
      if (k === 'prod') pintarProduccion();
      if (k === 'inv') pintarInventario();
      if (k === 'ped') pintarPedidos();
      if (k === 'bolsa') pintarBolsa();
      if (k === 'sec') pintarSecundarios();
      if (k === 'hist') pintarHistorial();
      if (k === 'prom') pintarPromedios();
      if (k === 'param') pintarParametros();
      window.scrollTo({ top: 0 });
      /* En la tablet la tira de módulos no cabe entera y rueda de lado. Si el
         que queda activo está fuera de vista —al abrir el app con el último
         módulo guardado, por ejemplo— se trae a la vista. */
      const bot = $(tabs[k]);
      if (bot && bot.parentElement) {
        bot.parentElement.scrollTo({ left: Math.max(0, bot.offsetLeft - 16), behavior: 'smooth' });
      }
    };
    Object.keys(tabs).forEach((k) => { $(tabs[k]).onclick = () => window.irA(k); });

    // producción
    const irDia = (f) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f || '')) return;
      ui.fecha = f; ui.abierta = null; ui.sinCupo = null; ui.sinTurnoHoy = null;
      recordarFecha(); pintarProduccion();
    };
    $('#inFecha').onchange = (e) => irDia(e.target.value || D.hoyISO());
    /* Flechas para moverse entre días sin abrir el calendario. */
    $('#btnDiaAnt').onclick = () => irDia(D.sumarDias(ui.fecha, -1));
    $('#btnDiaSig').onclick = () => irDia(D.sumarDias(ui.fecha, 1));
    $('#btnDiaHoy').onclick = () => irDia(D.sumarDias(D.hoyISO(), 1));
    $('#inFactor').onchange = (e) => {
      const n = Number(e.target.value); D.estado.params.factorTemporada = Number.isFinite(n) && n > 0 ? n : 1;
      D.guardarParams(); pintarProduccion();
    };
    $('#btnRepartir').onclick = () => {
      const r = C.repartir(D.estado, reg(), ui.fecha);
      ui.sinCupo = r.sinCupo; ui.sinTurnoHoy = r.sinTurnoHoy;
      D.guardarDias(); pintarProduccion();
      aviso(r.sinCupo.length ? `Repartido. ${r.sinCupo.length} claves no cupieron completas.` : 'Repartido entre los turnos.');
    };
    $('#btnAgregarPed').onclick = () => {
      const fecha = $('#pdFecha').value;
      const el = elegidoPedido();
      const cant = D.num($('#pdBolsas').value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) { aviso('Falta el día de entrega.', 'err'); $('#pdFecha').focus(); return; }
      if (!el) { aviso('Esa clave no existe. Desplegá el listado para verlas.', 'err'); $('#pdClave').focus(); return; }
      if (!cant || Number.isNaN(cant) || cant <= 0) {
        aviso('La cantidad tiene que ser un número mayor que cero.', 'err'); $('#pdBolsas').focus(); return;
      }
      /* El pedido viene como viene —unidades, bolsas o parrillas— y acá se
         pasa a las dos que se guardan: la bolsa, que es con la que calcula el
         app, y la unidad, que es con la que se coteja la hoja del cliente. */
      const unidad = $('#pdUnidad').value;
      const c = convertirPedido(el, cant, unidad);
      if (!c.bolsas) {
        aviso('Esa cantidad no llega ni a una bolsa.', 'err'); $('#pdBolsas').focus(); return;
      }
      const p = D.nuevoPedido({
        fecha, cliente: $('#pdCliente').value,
        codigo: el.pres ? el.pres.cod : '',
        clave: el.clave,
        unidades: c.unidades,
        bolsas: c.bolsas,
        pidio: unidad,
        cuenta: $('#pdCuenta').checked,
      });
      D.guardarPedidos();
      /* La fecha y el cliente se quedan: un pedido suele traer varias claves. */
      /* La clave se limpia y queda el foco ahí: lo que sigue es otra clave del
         mismo cliente, no la misma otra vez. */
      $('#pdBolsas').value = '';
      $('#pdClave').value = '';
      pintarPedidos(); pintarProduccion();
      const quien = el.pres ? el.pres.cod : el.clave;
      const dicho = { uni: `${n0(cant)} unidades = `, parr: `${n2(cant)} parrillas = `, bol: '' }[unidad];
      aviso(`${quien}: ${dicho}${n0(p.bolsas)} bolsas `
        + `para ${D.fechaCorta(fecha)}${p.cuenta ? ', suman al sugerido' : ''}.`);
      $('#pdClave').focus();
    };
    ['#pdClave', '#pdBolsas', '#pdUnidad'].forEach((s) => {
      $(s).addEventListener('input', pistaPedido);
      $(s).addEventListener('change', pistaPedido);
    });
    $('#pdClave').addEventListener('blur', pistaPedido);
    /* Enter en la clave pasa a la cantidad, que es el orden de captura. */
    $('#pdClave').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      pistaPedido();
      $('#pdBolsas').focus();
    });
    $('#pdBolsas').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $('#btnAgregarPed').click(); }
    });

    $('#btnResumen').onclick = () => window.Resumen.abrir(ui.fecha, aviso);
    $('#btnTraslado').onclick = () => abrirTraslado(ui.fecha);
    /**
     * La producción del día como código QR, para consultarla en el teléfono.
     *
     * Va la cadena ya resuelta de cada clave —stock, producción de ayer, venta
     * promedio de hoy y de mañana, sugerido— con los turnos y sus topes. Allá
     * se puede mover la producción para ver qué pasaría; es una simulación y
     * no vuelve acá. Lo que se decida se escribe en esta pantalla.
     */
    $('#btnProdQr').onclick = async () => {
      try {
        const RP = window.RetratoProd;
        const texto = RP.armar(ui.fecha, VERSION);
        const b64 = await window.Retrato.empacar(texto);
        const qr = window.qrcode(0, 'M');
        qr.addData(b64, 'Byte');
        qr.make();
        const lado = qr.getModuleCount();
        const px = Math.max(3, Math.floor(380 / lado));
        const r = RP.leer(texto);
        const conPedido = r.claves.filter((c) => c.pedHoy > 0 || c.pedMan > 0).length;
        await preguntar(`Producción del ${D.fechaCorta(ui.fecha)} para el teléfono`, `
          <div style="text-align:center">
            ${qr.createImgTag(px, px * 2)}
            <p class="dim" style="font-size:.85rem;margin:10px auto 0;max-width:48ch">
              Abrí <b>Producción</b> en el teléfono y escaneá esto. Van
              <b>${r.claves.length} claves</b> en el orden del catálogo y
              <b>${r.turnos.length} turnos</b> con sus topes.
            </p>
            <p class="dim" style="font-size:.78rem;margin:8px auto 0;max-width:48ch">
              La venta que viaja es la <b>venta promedio sola</b>, sin los pedidos en
              firme${conPedido ? `; los pedidos de ${conPedido} clave${conPedido === 1 ? '' : 's'} van aparte, en su propia línea` : ''}.
              Por eso el teórico de allá puede no ser el de acá, y se ve por qué.
            </p>
            <p class="dim" style="font-size:.78rem;margin:8px auto 0;max-width:48ch">
              ${b64.length.toLocaleString('es-GT')} caracteres · versión ${
            Math.round((lado - 17) / 4)} del QR · ${VERSION}.
              El teléfono no escribe nada acá.
            </p>
          </div>`, 'Listo');
      } catch (err) { aviso('No se pudo armar el código: ' + err.message, 'err'); }
    };

    $('#btnCalc').onclick = calcAbrir;
    $('#calcCerrar').onclick = calcCerrar;
    $('#calc').addEventListener('click', (e) => { if (e.target.id === 'calc') calcCerrar(); });
    $('#calcTec').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]');
      if (!b) return;
      if (b.dataset.k === 'copiar') calcCopiar(); else calcTecla(b.dataset.k);
    });
    /* Con la calculadora abierta el teclado es suyo: así se teclea la cuenta
       de corrido sin tener que apuntarle a los botones. */
    document.addEventListener('keydown', (e) => {
      if (!calcAbierta()) return;
      /* La calculadora ahora flota sin tapar la pantalla: si se está escribiendo en una casilla,
         el teclado es de la casilla. */
      if (e.target && e.target.closest && e.target.closest('input,textarea,select,[contenteditable]') && !e.target.closest('#calc')) return;
      const k = e.key;
      if (k === 'Escape') { calcCerrar(); return; }
      let t = null;
      if (/^[0-9.]$/.test(k)) t = k;
      else if (k === ',') t = '.';
      else if (['+', '-', '*', '/', '%'].includes(k)) t = k;
      else if (k === 'Enter' || k === '=') t = '=';
      else if (k === 'Backspace') t = 'back';
      else if (k === 'Delete' || k.toLowerCase() === 'c') t = 'C';
      if (!t) return;
      e.preventDefault();
      calcTecla(t);
    });
    $('#btnLimpiar').onclick = () => {
      C.limpiarReparto(reg()); ui.sinCupo = null; ui.sinTurnoHoy = null; D.guardarDias(); pintarProduccion(); aviso('Reparto borrado.');
    };

    /* Todo lo que se escribe o se elige en una tabla pasa por acá y casi todo
       termina repintando. Envuelto, la vista se queda donde estaba. */
    document.addEventListener('change', (e) => sinMoverse(() => cambioEnTabla(e)));

    function cambioEnTabla(e) {
      const d = e.target.dataset || {};
      if (d.clave && d.turno) {
        const v = D.num(e.target.value);
        const r = reg();
        if (v == null || v === 0) delete r.turnos[d.clave][d.turno];
        else if (!Number.isNaN(v)) r.turnos[d.clave][d.turno] = Math.round(v * 100) / 100;
        D.guardarDias(); pintarProduccion();
      } else if (d.stock || d.prodayer || d.invpm) {
        const clave = d.stock || d.prodayer || d.invpm;
        const campo = d.stock ? 'stockAyer' : (d.prodayer ? 'prodAyer' : 'invPM');
        const v = D.num(e.target.value);
        reg()[campo][clave] = (v == null || Number.isNaN(v)) ? null : v;
        D.guardarDias(); pintarInventario();
      } else if (d.pedb) {
        const v = D.num(e.target.value);
        const p = D.estado.pedidos[d.pedb];
        if (p && v != null && !Number.isNaN(v) && v > 0) {
          p.bolsas = Math.round(v);
          /* Con bolsa de un pan, unidades y bolsas son lo mismo: se mueven juntas. */
          const pr = p.codigo ? D.presentacionDe(p.codigo) : null;
          if (!pr || (Number(pr.uxb) || 1) === 1) p.unidades = p.bolsas;
        }
        D.guardarPedidos(); pintarPedidos(); pintarProduccion();
      } else if (e.target.id === 'pedFecha') {
        ui.pedFecha = e.target.value || '';
        pintarPedidos();
      } else if (e.target.id === 'pedResFecha') {
        ui.pedResFecha = e.target.value || '';
        pintarResumenPed();
      } else if (e.target.id === 'inVentaClave') {
        ui.ventaClave = e.target.value; pintarVenta();
      } else if (d.cz5) {
        window.Venta.escribirCz5(ui.fecha, d.cz5, e.target.value);
        pintarCz5();
      } else if (d.presact) {
        /* Apagar no borra: los pedidos viejos guardan el código y hay que
           poder seguir leyéndolos. Sólo deja de ofrecerse al capturar. */
        D.guardarPresentacion(d.presact, { activa: e.target.checked ? undefined : false });
        pintarPresentaciones(); pintarPedidos();
      } else if (e.target.id === 'buscaPres') {
        ui.buscaPres = e.target.value;
        pintarPresentaciones();
      } else if (d.margen) {
        /* Vacío devuelve esa clave al general; un cero escrito es un cero
           a propósito, que es imprimir clavado contra lo producido. */
        const P = D.estado.params;
        const t = String(e.target.value).trim();
        const n = Number(t);
        const fila = P.bolsaMargen.por[d.margen] || {};
        if (t === '' || !Number.isFinite(n) || n < 0) delete fila[d.mcampo];
        else fila[d.mcampo] = n;
        if (Object.keys(fila).length) P.bolsaMargen.por[d.margen] = fila;
        else delete P.bolsaMargen.por[d.margen];
        D.guardarParams(); pintarBolsaMargen(); pintarBolsa();
      } else if (d.pedcta) {
        const p = D.estado.pedidos[d.pedcta];
        if (p) p.cuenta = e.target.checked;
        D.guardarPedidos(); pintarPedidos(); pintarProduccion();
      } else if (d.prom) {
        const v = D.num(e.target.value);
        const fila = D.estado.prom[d.prom] || (D.estado.prom[d.prom] = [0, 0, 0, 0, 0, 0, 0]);
        fila[+d.dia] = (v == null || Number.isNaN(v)) ? 0 : Math.round(v);
        D.guardarProm(); pintarPromedios();
      } else if (e.target.closest('#pParam')) {
        if (cambiosParametros(e)) return;
        const id = e.target.id, P = D.estado.params;
        if (id === 'inModo') P.horizonteModo = e.target.value;
        else if (id === 'inCorte') P.cortePorProduccion = Math.max(1, Number(e.target.value) || 1);
        else if (id === 'inFijo') P.horizonteFijo = Math.max(1, Number(e.target.value) || 1);
        else if (id === 'inFactor2') P.factorTemporada = Math.max(0, Number(e.target.value) || 1);
        else if (id === 'inFactorDic') P.factorDicAuto = !!e.target.checked;
        else if (id === 'inAnt') P.pedidos.anticipacion = Math.max(0, Math.round(Number(e.target.value) || 0));
        /* La referencia se guarda en el domingo de esa semana, así da igual
           qué día del rango se elija. */
        else if (id === 'inRotDesde') {
          const v = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(v)) P.rotacion.desde = D.domingoDe(v);
          D.guardarParams(); pintarParametros(); pintarProduccion(); return;
        } else if (id === 'inRotAm') {
          P.rotacion.amPrimero = e.target.value;
          D.guardarParams(); pintarParametros(); pintarProduccion(); return;
        } else if (id === 'chkBolsaDom' || id === 'inBolsaDomPlanta' || id === 'inBolsaDomSem') {
          if (id === 'chkBolsaDom') P.bolsaDomingo.activo = e.target.checked;
          else if (id === 'inBolsaDomPlanta') P.bolsaDomingo.planta = e.target.value;
          else P.bolsaDomingo.semanas = Math.max(1, Math.round(Number(e.target.value) || 4));
          D.guardarParams(); pintarParametros(); pintarBolsa(); return;
        } else if (id === 'inMargenDef' || id === 'inMargenEst') {
          const n = Number(e.target.value);
          const v = Number.isFinite(n) && n >= 0 ? n : 0;
          P.bolsaMargen[id === 'inMargenDef' ? 'def' : 'est'] = v;
          D.guardarParams(); pintarBolsaMargen(); pintarBolsa(); return;
        }
        else return;
        D.guardarParams();
      }
    }

    document.addEventListener('click', (e) => {
      const fp = e.target.closest('[data-fped]');
      if (fp) { ui.filtroPed = fp.dataset.fped; pintarPedidos(); return; }
      if (e.target.closest('#btnPedFechaNo')) { ui.pedFecha = ''; pintarPedidos(); return; }
      const pe = e.target.closest('[data-pedent]');
      if (pe) {
        D.estado.pedidos[pe.dataset.pedent].estado = 'entregado';
        D.guardarPedidos(); pintarPedidos(); pintarProduccion(); aviso('Pedido marcado entregado.');
        return;
      }
      const pr = e.target.closest('[data-pedreab]');
      if (pr) {
        D.estado.pedidos[pr.dataset.pedreab].estado = 'pendiente';
        D.guardarPedidos(); pintarPedidos(); pintarProduccion(); aviso('Pedido reabierto.');
        return;
      }
      const pb = e.target.closest('[data-pedborrar]');
      if (pb) {
        const p = D.estado.pedidos[pb.dataset.pedborrar];
        preguntar('Borrar el pedido',
          `<p>Se quita <b>${esc(p.clave)}</b>, ${esc(n0(p.bolsas))} bolsas para ${esc(p.cliente || 'sin cliente')}
             del ${esc(D.fechaCorta(p.fecha))}.</p>
           <p>Si ya se entregó, mejor márcalo entregado: así queda el registro.</p>`, 'Borrar')
          .then((si) => {
            if (!si) return;
            delete D.estado.pedidos[pb.dataset.pedborrar];
            D.guardarPedidos(); pintarPedidos(); pintarProduccion(); aviso('Pedido borrado.');
          });
        return;
      }
      const tb = e.target.closest('[data-tabla]');
      if (tb) { exportarTabla(tb.dataset.tabla); return; }
      const vi = e.target.closest('[data-vista]');
      if (vi) { ui.vistaHist = vi.dataset.vista; pintarHistorial(); return; }
      if (e.target.closest('#btnDesdeCal')) {
        const P = D.estado.params;
        const fam = ui.famMatriz || '';
        const nueva = C.matrizDesdeCalendario(P, fam ? plantasDeFamilia(fam) : null);
        if (fam) P.cobertura.familias[fam] = nueva; else P.cobertura.general = nueva;
        P.horizonteModo = 'tabla';
        $('#inModo').value = 'tabla';
        D.guardarParams(); pintarMatriz();
        aviso('Tabla armada con los días del calendario. Ahora se puede ajustar a mano.');
        return;
      }
      const b = e.target.closest('.verDet');
      if (b) { ui.abierta = ui.abierta === b.dataset.clave ? null : b.dataset.clave; pintarProduccion(); return; }
      const vp = e.target.closest('.verPed');
      if (vp) {
        ui.resAbierta = ui.resAbierta === vp.dataset.ped ? null : vp.dataset.ped;
        pintarResumenPed(); return;
      }
      const ab = e.target.closest('[data-abrir]');
      if (ab) { ui.fecha = ab.dataset.abrir; recordarFecha(); window.irA('prod'); aviso('Abierto ' + D.fechaCorta(ui.fecha)); return; }
      const bo = e.target.closest('[data-borrar]');
      if (bo) {
        preguntar('Borrar el día', `<p>Se quita ${esc(D.fechaCorta(bo.dataset.borrar))} del historial. No se puede deshacer.</p>`, 'Borrar')
          .then((si) => { if (si) { delete D.estado.dias[bo.dataset.borrar]; D.guardarDias(); pintarHistorial(); aviso('Día borrado.'); } });
      }
    });

    // guardar / reiniciar
    $('#diaTrab').onclick = () => {
      /* Lleva a donde se cambia el día y abre el calendario de una vez. */
      window.irA('prod');
      const inp = $('#inFecha');
      inp.scrollIntoView({ block: 'center', behavior: 'smooth' });
      inp.focus();
      try { inp.showPicker(); } catch (_) { /* sin calendario emergente: queda el foco */ }
    };
    $('#btnGuardarDia').onclick = () => {
      const r = reg(), t = calc();
      r.calc = {};
      t.filas.forEach((f) => {
        r.calc[f.clave] = {
          sugeridoQQ: f.sugeridoQQ, teoricoHoy: Math.round(f.teoricoHoy),
          teoricoManana: Math.round(f.teoricoManana),
          cobertura: f.cobertura == null ? null : Math.round(f.cobertura * 10) / 10,
          alerta: f.alerta, promDia: Math.round(f.promDia),
          stockAyer: Math.round(f.stockAyer), prodAyerQQ: f.prodAyerQQ,
          difVenta: f.difVenta == null ? null : Math.round(f.difVenta),
        };
      });
      r.cerrado = true; r.guardadoEn = new Date().toISOString();
      if (D.guardarDias()) { aviso(`Guardado ${D.fechaCorta(ui.fecha)}.`); pintarProduccion(); sincronizar(false); setTimeout(publicarPrecision, 200); }
      else aviso('No se pudo guardar: el almacenamiento del navegador está lleno. Descarga un respaldo y borra días viejos.', 'err');
    };
    $('#btnReiniciar').onclick = async () => {
      if (await preguntar('Empezar de nuevo',
        '<p>Borra el inventario, la producción y el reparto <b>de este día</b>. Los ajustes, los promedios y el historial no se tocan.</p>', 'Borrar el día')) {
        D.estado.dias[ui.fecha] = D.registroVacio(ui.fecha);
        D.guardarDias(); ui.abierta = null; pintarProduccion(); pintarInventario(); aviso('Día en blanco.');
      }
    };

    // inventario
    $('#btnCopiarAyer').onclick = () => {
      const f = D.diaPrevio(ui.fecha, 'inv');
      if (!f) { aviso('No hay ningún día anterior con INV PM guardado.', 'err'); return; }
      const prev = D.migrar(D.estado.dias[f]), r = reg();
      let n = 0;
      D.claves().forEach((c) => {
        const v = prev.invPM[c];
        if (v != null) { r.stockAyer[c] = v; n++; }
      });
      D.guardarDias(); pintarInventario();
      aviso(`STOCK AYER cargado con el INV PM de ${D.fechaCorta(f)}: ${n} claves.`);
    };

    /* El INV PM es el cierre del día de la hoja: primero se decide a qué día
       entra y recién después se escribe. */
    async function entraEn(fecha, que) {
      if (!fecha || fecha === ui.fecha) return ui.fecha;
      const si = await preguntar('La hoja trae otra fecha',
        `<p>La hoja dice <b>${esc(D.fechaCorta(fecha))}</b> y estás trabajando el <b>${esc(D.fechaCorta(ui.fecha))}</b>.</p>
         <p>¿Guardo ${esc(que || 'el INV PM')} en el día de la hoja?</p>`, 'Usar el de la hoja');
      if (!si) return ui.fecha;
      ui.fecha = fecha; ui.abierta = null; recordarFecha();
      return fecha;
    }

    $('#btnFoto').onclick = () => window.Lector.abrir(async (res) => {
      const destino = await entraEn(res.fecha);
      const n = aplicarCrudo(res.crudo, destino);
      if (res.blob) await descargar(res.blob, res.nombre, TIPO_XLSX);
      pintarInventario(); pintarProduccion();
      aviso(`INV PM de ${n} claves en ${D.fechaCorta(destino)}.`
        + (res.blob ? ' El Excel se descargó.' : '')
        + (res.dudosas && res.dudosas.length ? ` Revisa: ${res.dudosas.join(', ')}.` : ''));
    });

    /* La foto de Zona 2 trae lo que YA se produjo, así que pisa el reparto de
       esos turnos en vez de sumarse: lo que diga la hoja es lo que hubo. Los
       demás turnos no se tocan.
       Va al día que dice la hoja, sin preguntar: esa foto llega al día
       siguiente y siempre trae la producción de ayer. Preguntarlo todos los
       días sería un clic de más para la respuesta de siempre. */
    $('#btnFotoZ2').onclick = () => window.LectorZ2.abrir(async (res) => {
      const destino = res.fecha || ui.fecha;
      const r = D.registro(destino);
      const ids = D.turnosDeArea('Z2').map((t) => t.id);
      let n = 0;
      D.clavesDeArea('Z2').forEach((c) => {
        if (!r.turnos[c]) r.turnos[c] = {};
        ids.forEach((t) => { delete r.turnos[c][t]; });
        const fila = res.matriz[c];
        if (!fila) return;
        Object.entries(fila).forEach(([t, v]) => { r.turnos[c][t] = v; });
        n++;
      });
      D.guardarDias();
      pintarInventario(); pintarProduccion();
      const qq = Object.values(res.matriz).reduce((a, f) =>
        a + Object.values(f).reduce((x, v) => x + v, 0), 0);
      const dudo = res.dudosas && res.dudosas.length
        ? ` Revisa ${res.dudosas.length} celda${res.dudosas.length > 1 ? 's' : ''}.` : '';
      if (!n) {
        aviso('La hoja no trajo ninguna clave de Zona 2. No se guardó nada.', 'err');
        return;
      }
      aviso(`Producción de Zona 2 guardada en el ${D.fechaCorta(destino)}: `
        + `${n} claves, ${n2(C.redondea(qq, 2))} qq.${dudo}`);
      /* La hoja casi siempre es del día anterior, así que lo leído no aparece
         en la tabla que se está viendo. Se dice dónde quedó y se ofrece ir,
         porque si no parece que no se guardó. */
      if (destino !== ui.fecha) {
        const ir = await preguntar('La hoja es de otro día',
          `Lo leído quedó guardado en el <b>${esc(D.fechaCorta(destino))}</b>, que es la fecha de `
          + `la hoja, y el día a producir es el <b>${esc(D.fechaCorta(ui.fecha))}</b>. `
          + `Desde acá lo ves en la línea «Producido el ${esc(D.fechaCorta(destino))}» de la `
          + `tarjeta de Zona 2, y alimenta la columna QQ PM Z2 de la hoja de bolsa.`,
          'Ir a ese día');
        if (ir === true) {
          ui.fecha = destino;
          ui.abierta = null; ui.sinCupo = null; ui.sinTurnoHoy = null;
          $('#inFecha').value = destino;
          recordarFecha(); pintarProduccion(); pintarInventario();
        }
      }
    });

    // impresión bolsa
    $('#inFechaBolsa').onchange = (e) => {
      ui.fechaBolsa = e.target.value || D.hoyISO(); pintarBolsa();
    };
    $('#inMu1').onchange = (e) => {
      window.Bolsa.escribir(ui.fechaBolsa, 'mu1', null, e.target.value);
      pintarBolsa();
    };
    $('#inMargenDia').onchange = (e) => {
      window.Bolsa.escribir(ui.fechaBolsa, 'margen', null, e.target.value);
      pintarBolsa();
    };
    $('#tbodyBolsa').addEventListener('change', (e) => {
      const t = e.target;
      if (!t.matches('input.inqq')) return;
      sinMoverse(() => {
        window.Bolsa.escribir(ui.fechaBolsa, t.dataset.bcampo, t.dataset.bid, t.value);
        pintarBolsa();
      });
    });
    /* Enter baja por la misma columna, que es como se llena una hoja así: una
       columna entera de arriba abajo, no una fila a la vez. */
    /* Un toque en la celda del teléfono o la tablet selecciona lo que hay,
       para escribir encima sin tener que borrar. */
    $('#btnBolsaPdf').onclick = async () => {
      try {
        const { blob, nombre } = window.Bolsa.pdf(ui.fechaBolsa);
        const r = await descargar(blob, nombre, window.Archivo.TIPO_PDF);
        if (r.modo === 'cancelado') return;
        aviso(`Hoja completa guardada${donde(r)}: carta acostada, en una hoja.`);
      } catch (err) { aviso('No se pudo armar el PDF: ' + err.message, 'err'); }
    };
    /**
     * El retrato del día como código QR, para la app del teléfono.
     *
     * Va la hoja ya resuelta —fuentes, promedio de domingos, márgenes por
     * clave— y queda para el teléfono lo que se escribe a mano: el OH, los
     * quintales de la mañana de Zona 2, las manuales y el MU1. El teléfono
     * lee y calcula; nunca escribe de vuelta.
     */
    $('#btnBolsaQr').onclick = async () => {
      try {
        const texto = window.Retrato.armar(ui.fechaBolsa, VERSION);
        const b64 = await window.Retrato.empacar(texto);
        /* Corrección de errores media: la pantalla de una laptop es un
           soporte limpio, y bajar de alta a media deja más sitio para el
           dato, que es lo que vuelve el código fácil de leer de lejos. */
        const qr = window.qrcode(0, 'M');
        qr.addData(b64, 'Byte');
        qr.make();
        const lado = qr.getModuleCount();
        const px = Math.max(3, Math.floor(360 / lado));
        const filas = window.Bolsa.enTotal(window.Bolsa.calcular(ui.fechaBolsa));
        const aMano = filas.filter((f) => f.final && f.plantas
          && f.plantas.includes('Z2')).length;
        await preguntar(`Hoja del ${D.fechaCorta(ui.fechaBolsa)} para el teléfono`, `
          <div style="text-align:center">
            ${qr.createImgTag(px, px * 2)}
            <p class="dim" style="font-size:.85rem;margin:10px auto 0;max-width:46ch">
              Abrí <b>Hoja de bolsa</b> en el teléfono y escaneá esto. Van
              <b>${filas.length} filas</b> con sus quintales, sus márgenes y el OH que
              ya esté puesto${aMano ? `, y quedan <b>${aMano}</b> de Zona 2 para escribir allá` : ''}.
            </p>
            <p class="dim" style="font-size:.78rem;margin:8px auto 0;max-width:46ch">
              ${b64.length.toLocaleString('es-GT')} caracteres · versión ${
            Math.round((lado - 17) / 4)} del QR · ${VERSION}.
              El teléfono no escribe nada acá.
            </p>
          </div>`, 'Listo');
      } catch (err) { aviso('No se pudo armar el código: ' + err.message, 'err'); }
    };
    $('#btnOrdenPdf').onclick = async () => {
      try {
        const { blob, nombre, lineas } = window.Bolsa.ordenPdf(ui.fechaBolsa);
        if (!lineas) { aviso('Todavía no hay nada que imprimir ese día.', 'warn'); return; }
        const r = await descargar(blob, nombre, window.Archivo.TIPO_PDF);
        if (r.modo === 'cancelado') return;
        aviso(`Orden guardada${donde(r)}: ${lineas} claves en ¼ de carta.`);
      } catch (err) { aviso('No se pudo armar la orden: ' + err.message, 'err'); }
    };
    $('#btnHojaImg').onclick = async () => {
      try {
        const R = window.Resumen;
        const { cv, nombre } = window.Bolsa.hojaImagen(ui.fechaBolsa);
        const res = await R.compartir(await R.aBlob(cv), nombre, 'Impresión de bolsa');
        aviso(res === 'compartido' ? 'Hoja compartida.'
          : (res === 'cancelado' ? 'Cancelado.' : `Hoja ${res}.`));
      } catch (err) { aviso('No se pudo armar la imagen: ' + err.message, 'err'); }
    };
    $('#btnOrdenImg').onclick = async () => {
      try {
        const R = window.Resumen;
        const { cv, nombre, lineas } = window.Bolsa.ordenImagen(ui.fechaBolsa);
        if (!lineas) { aviso('Todavía no hay nada que imprimir ese día.', 'warn'); return; }
        const res = await R.compartir(await R.aBlob(cv), nombre, 'Impresión de bolsa');
        aviso(res === 'compartido' ? 'Orden compartida.'
          : (res === 'cancelado' ? 'Cancelado.' : `Orden ${res}.`));
      } catch (err) { aviso('No se pudo armar la imagen: ' + err.message, 'err'); }
    };

    // cálculos secundarios
    /* Escucha toda la pestaña, no sólo la lista de tarjetas: el CZ3 / CZ5 vive
       dentro de la tarjeta del conteo, que está fuera de `#secCont`. */
    $('#pSec').addEventListener('change', (e) => sinMoverse(() => cambioEnSec(e)));

    function cambioEnSec(e) {
      const t = e.target;
      if (t.dataset.sectarj) { window.Secundarios.alternar(t.dataset.sectarj, t.checked); pintarSecundarios(); return; }
      if (t.dataset.h2f) { ui.hd2Fecha = t.value || null; pintarSecundarios(); return; }
      if (t.dataset.h2meta) { window.Hd2.ponerMeta(t.value); pintarSecundarios(); return; }
      if (t.dataset.h2) { window.Hd2.escribir(ui.hd2Fecha || D.hoyISO(), t.dataset.h2, t.value); pintarSecundarios(); return; }
      if (t.dataset.emp === 'dia1') { ui.empDia1 = t.value; pintarEmpaque(); return; }
      if (t.dataset.emp === 'semanas') { const v = Math.round(Number(t.value)); if (v > 0) { empCfg().semanas = v; D.guardarParams(); } pintarEmpaque(); return; }
      if (!t.matches('input.inqq')) return;
      const S = window.Secundarios, d = t.dataset;
      /* El conteo de CZ5 comparte tarjeta pero no hoja: lo suyo se guarda en
         el día y lo atiende su propio manejador. */
      if (d.cz5) return;
      const datos = S.leer();
      if (d.st) S.escribir(datos, d.st, d.sf, d.sc, t.value);
      else if (d.sb) {
        if (!datos.belca) datos.belca = {};
        if (!datos.belca[d.sb]) datos.belca[d.sb] = {};
        const v = String(t.value).trim();
        if (v === '') delete datos.belca[d.sb][d.sc]; else datos.belca[d.sb][d.sc] = v;
        S.grabar(datos);
      } else if (d.scz) {
        if (!datos.cz) datos.cz = {};
        const v = String(t.value).trim();
        if (v === '') delete datos.cz[d.scz]; else datos.cz[d.scz] = v;
        S.grabar(datos);
      }
      pintarSecundarios();
    }
    /* Rutas y CEDI dejan sus datos en este mismo sitio: si cambian con la pestaña abierta, se repinta. */
    window.addEventListener('storage', (e) => {
      if (!/^rz\.(rutas|cedi)\./.test(e.key || '')) return;
      clearTimeout(window.__hd2t); window.__hd2t = setTimeout(() => { if ($('#pSec') && !$('#pSec').hidden) sinMoverse(pintarSecundarios); }, 300);
    });
    $('#pSec').addEventListener('click', (e) => {
      if (e.target.closest('#btnSecTarj')) { ui.secTarj = !ui.secTarj; pintarTarjetasSec(); return; }
      const u2 = e.target.closest('[data-h2usar]');
      if (u2) {
        window.Bolsa.escribir(ui.fecha, 'manual', 'man:5HD2', u2.dataset.h2usar);
        try { pintarBolsa(); } catch (_) {}
        aviso(`5HD2: ${u2.dataset.h2usar} bolsas en Impresión de bolsa del ${D.fechaCorta(ui.fecha)}.`); return;
      }
      const b = e.target.closest('[data-empusar]'); if (!b) return;
      const S = window.Secundarios, datos = S.leer();
      if (!datos.cz) datos.cz = {};
      datos.cz.cz5Bolsas = String(b.dataset.empusar); S.grabar(datos);
      pintarSecundarios(); aviso(`Empacar CZ5: ${b.dataset.empusar} perchas.`);
    });
    $('#secCont').addEventListener('click', (e) => {
      const b = e.target.closest('[data-secmov],[data-secedit],[data-secfila],[data-secquitar],[data-secagregar],[data-secinicial]');
      if (!b) return;
      const S = window.Secundarios, d = b.dataset;
      if (d.secmov) S.mover(d.secmov, Number(d.paso));
      else if (d.secedit) editando = editando === d.secedit ? null : d.secedit;
      else if (d.secfila) S.moverFila(d.secfila, d.f, Number(d.paso));
      else if (d.secquitar) S.quitarFila(d.secquitar, d.f);
      else if (d.secagregar) {
        const err = S.agregarFila(d.secagregar, $('#secNClave').value, $('#secNPor').value, $('#secNEtq').value);
        if (err) { aviso(err); return; }
      } else if (d.secinicial) S.restablecerTabla(d.secinicial);
      pintarSecundarios();
    });
    $('#btnSecLimpiar').onclick = async () => {
      if (!await preguntar('Limpiar los cálculos',
        '<p>Se borra todo lo escrito en esta pestaña. No afecta inventario, producción ni historial.</p>',
        'Limpiar')) return;
      window.Secundarios.limpiar(); pintarSecundarios(); aviso('Cálculos en cero.');
    };

    $('#btnImportInv').onclick = () => $('#fileInv').click();
    $('#fileInv').onchange = (e) => importar(e, async (libro, archivo) => {
      const { crudo, origen } = await X.leerInventario(libro);
      if (!crudo || !Object.keys(crudo).length) throw new Error('No encontré inventario en ese archivo.');
      const m = /(\d{4})[_-](\d{2})[_-](\d{2})/.exec(archivo.name || '');
      const destino = await entraEn(m ? `${m[1]}-${m[2]}-${m[3]}` : null);
      const n = aplicarCrudo(crudo, destino);
      pintarInventario(); pintarProduccion();
      return `INV PM de ${n} claves en ${D.fechaCorta(destino)} (${origen}).`;
    });

    // promedios
    $('#btnImportProm').onclick = () => $('#fileProm').click();
    $('#fileProm').onchange = (e) => importar(e, async (libro) => {
      const { prom, n } = await X.leerPromedios(libro);
      Object.assign(D.estado.prom, prom); D.guardarProm(); pintarPromedios();
      return `Promedios actualizados en ${n} claves.`;
    });
    $('#btnResetProm').onclick = async () => {
      if (await preguntar('Volver a los promedios de fábrica', '<p>Se pierden los cambios que hayas hecho a mano.</p>', 'Restaurar')) {
        D.estado.prom = JSON.parse(JSON.stringify(D.PROM_INICIAL)); D.guardarProm(); pintarPromedios(); aviso('Promedios restaurados.');
      }
    };

    // historial
    $('#btnExportHist').onclick = () => exportarTabla('todo');
    $('#btnImportHist').onclick = () => $('#fileHist').click();
    $('#fileHist').onchange = (e) => importar(e, async (libro) => {
      const { dias, resumen } = await X.leerHistorial(libro);
      if (!resumen.dias) {
        throw new Error('No encontré hojas de historial. Deben llamarse Hx Prod, Hx Prod_x_Turno o Hx Inv.');
      }
      const nuevos = Object.keys(dias).filter((f) => !D.estado.dias[f]).length;
      const pisa = Object.keys(dias).length - nuevos;
      const si = await preguntar('Subir historial',
        `<p>El archivo trae <b>${resumen.dias} días</b> en ${esc(resumen.hojas.join(', '))}.</p>
         <p>${nuevos} se agregan${pisa ? ` y ${pisa} ya existen: en esos se completa lo que falte sin borrar lo que ya hay` : ''}.</p>`,
        'Subir');
      if (!si) return 'Cancelado.';
      Object.entries(dias).forEach(([f, nuevo]) => {
        if (!D.estado.dias[f]) { D.estado.dias[f] = nuevo; return; }
        const r = D.migrar(D.estado.dias[f]);
        Object.entries(nuevo.invPM).forEach(([c, v]) => { if (r.invPM[c] == null) r.invPM[c] = v; });
        r.prodImport = { ...(nuevo.prodImport || {}), ...(r.prodImport || {}) };
        r.turnoImport = { ...(nuevo.turnoImport || {}), ...(r.turnoImport || {}) };
      });
      D.guardarDias(); pintarHistorial();
      return `Historial subido: ${resumen.dias} días.`;
    });
    $('#btnRespaldo').onclick = async () => {
      const data = { version: VERSION, fecha: new Date().toISOString(),
        params: D.estado.params, prom: D.estado.prom, pedidos: D.estado.pedidos,
        dias: D.estado.dias, bolsa: D.estado.bolsa };
      const r = await descargar(new Blob([JSON.stringify(data)], { type: 'application/json' }),
        `Respaldo_Produccion_${D.hoyISO().replace(/-/g, '_')}.json`, TIPO_JSON);
      if (r.modo === 'cancelado') return;
      aviso('Respaldo guardado' + donde(r) + '. Guárdalo fuera de la tablet.');
    };
    $('#btnRestaurar').onclick = () => $('#fileResp').click();
    $('#fileResp').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (!d || typeof d !== 'object' || !d.dias) throw new Error('El archivo no es un respaldo de esta app.');
        if (!await preguntar('Restaurar respaldo',
          `<p>Reemplaza ajustes, promedios e historial por los del archivo (${Object.keys(d.dias).length} días).</p>`, 'Restaurar')) return;
        D.estado.params = D.fusionarParams(d.params);
        if (d.prom) D.estado.prom = d.prom;
        if (d.pedidos) D.estado.pedidos = d.pedidos;
        if (d.bolsa) D.estado.bolsa = d.bolsa;
        D.estado.dias = d.dias;
        D.guardarParams(); D.guardarProm(); D.guardarPedidos(); D.guardarDias(); D.guardarBolsa();
        pintarHistorial(); aviso('Respaldo restaurado.');
      } catch (err) { aviso('No se pudo restaurar: ' + err.message, 'err'); }
    };

    // ajustes: importar rendimientos
    document.addEventListener('click', (e) => {
      if (e.target.closest('#btnImportRend')) $('#fileRend').click();
      const P = D.estado.params;
      const ed = e.target.closest('[data-editar]');
      if (ed) { fichaProducto(ed.dataset.editar); return; }
      if (e.target.closest('#btnNuevoProd')) { fichaProducto(null); return; }
      if (e.target.closest('#btnPresNuevaParam')) { fichaPresentacion('', null); return; }
      const pe = e.target.closest('[data-presed]');
      if (pe) { fichaPresentacion(pe.dataset.presed, null); return; }
      /* Desde la captura: se crea y se vuelve al formulario con el código ya
         puesto, para seguir con el pedido sin perder lo escrito. */
      const pn = e.target.closest('#btnPresNueva');
      if (pn) {
        fichaPresentacion(pn.dataset.cod, (cod) => {
          $('#pdClave').value = cod;
          pistaPedido();
        });
        return;
      }

      if (e.target.closest('#btnBolsaTodas')) {
        P.bolsaFuera = []; D.guardarParams(); pintarBolsaClaves(); pintarBolsa();
        aviso('Todas las filas entran en la hoja de bolsa.'); return;
      }
      if (e.target.closest('#btnBolsaNinguna')) {
        P.bolsaFuera = [...new Set(window.Bolsa.filas(P, true).map((f) => f.id))];
        D.guardarParams(); pintarBolsaClaves(); pintarBolsa();
        aviso('Hoja de bolsa vacía: marca las que sí uses.'); return;
      }
      if (e.target.closest('#btnBolsaFuentesDef')) {
        P.bolsaFuentes = {}; D.guardarParams(); pintarBolsaFuentes(); pintarBolsaClaves(); pintarBolsa();
        aviso('Cada turno vuelve a contar en su propio momento y en el día a producir.'); return;
      }
      if (e.target.closest('#btnBolsaOrden')) {
        P.bolsaOrden = []; D.guardarParams(); pintarBolsaClaves(); pintarBolsa();
        aviso('La hoja vuelve al orden de las áreas de producción.'); return;
      }

      // --- feriados ---
      if (e.target.closest('#btnAddFeriado')) {
        const fe = $('#inFerFecha').value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fe)) { aviso('Pon la fecha del feriado.', 'err'); return; }
        if ((P.feriados || []).some((x) => x.fecha === fe)) { aviso('Ese feriado ya está puesto.', 'err'); return; }
        P.feriados.push(D.feriadoNuevo(fe, ($('#inFerNom').value || '').trim() || 'Feriado'));
        D.guardarParams(); pintarParametros(); pintarProduccion();
        aviso(`Feriado del ${D.fechaCorta(fe)} agregado: se descansa el día anterior y se produce el feriado.`);
        return;
      }
      /* Cada toque pasa la celda al siguiente estado. En la tablet es un solo
         toque, que es como se corrige una hoja así. */
      const cel = e.target.closest('.celfer');
      if (cel) {
        const f = P.feriados[+cel.dataset.fer];
        if (!f) return;
        const dia = f.dias[cel.dataset.dia] || (f.dias[cel.dataset.dia] = {});
        const act = dia[cel.dataset.cel] || 'SI';
        const i = D.ESTADOS.findIndex((x) => x.id === act);
        dia[cel.dataset.cel] = D.ESTADOS[(i + 1) % D.ESTADOS.length].id;
        D.guardarParams(); pintarFeriados(); pintarProduccion();
        return;
      }
      const fdel = e.target.closest('[data-ferdel]');
      if (fdel) {
        const f = P.feriados[+fdel.dataset.ferdel];
        if (!f) return;
        preguntar('Quitar el feriado',
          `<p>Los días del <b>${esc(f.nombre)}</b> vuelven al calendario de la semana.</p>`, 'Quitar')
          .then((si) => {
            if (!si) return;
            P.feriados.splice(+fdel.dataset.ferdel, 1);
            D.guardarParams(); pintarParametros(); pintarProduccion(); aviso('Feriado quitado.');
          });
        return;
      }
      const fimg = e.target.closest('[data-ferimg]');
      if (fimg) { compartirFeriado(P.feriados[+fimg.dataset.ferimg]); return; }
      const qu = e.target.closest('[data-quitar]');
      if (qu) {
        const c = qu.dataset.quitar;
        preguntar('Quitar el producto',
          `<p>Se saca <b>${esc(c)}</b> del catálogo. El historial ya guardado no se toca, pero la clave deja de aparecer.</p>
           <p>Si sólo quieres dejar de producirla, desmarca <b>Activo</b> en vez de quitarla.</p>`, 'Quitar')
          .then((si) => {
            if (!si) return;
            P.catalogo = P.catalogo.filter((x) => x !== c);
            if (!P.quitados.includes(c)) P.quitados.push(c);
            delete P.prod[c];
            D.guardarParams(); pintarParametros(); aviso(`${c} fuera del catálogo.`);
          });
        return;
      }
      if (e.target.closest('#btnNuevoDif')) {
        preguntarTexto('Nuevo cálculo', 'Clave destino (una del catálogo)', '').then((destino) => {
          if (!destino) return;
          P.diferenciados.push({ destino: destino.trim().toUpperCase(), activo: true,
            partes: [{ clave: destino.trim().toUpperCase(), mult: 1, div: 1 }] });
          D.guardarParams(); pintarParametros(); aviso('Cálculo agregado.');
        });
        return;
      }
      const dm = e.target.closest('[data-dmas]');
      if (dm) { P.diferenciados[+dm.dataset.dmas].partes.push({ clave: '', mult: 1, div: 1 }); D.guardarParams(); pintarParametros(); return; }
      const dq = e.target.closest('[data-dquitar]');
      if (dq) { P.diferenciados[+dq.dataset.dquitar].partes.splice(+dq.dataset.j, 1); D.guardarParams(); pintarParametros(); return; }
      const db = e.target.closest('[data-dborrar]');
      if (db) { P.diferenciados.splice(+db.dataset.dborrar, 1); D.guardarParams(); pintarParametros(); return; }
      if (e.target.closest('#btnResetParam')) {
        preguntar('Volver a los valores de fábrica',
          '<p>Se pierden topes, múltiplos, vida útil, plantas y calendario que hayas cambiado.</p>'
          + '<p>Lo que guardaste como <b>tus valores</b> no se toca.</p>', 'Restaurar')
          .then((si) => {
            if (!si) return;
            D.estado.params = D.paramsPorDefecto();
            D.guardarParams(); pintarParametros(); pintarProduccion();
            aviso('Parámetros de fábrica restaurados.');
          });
        return;
      }
      if (e.target.closest('#btnCarpCambiar')) {
        window.Archivo.elegirCarpeta()
          .then((n) => { if (n) aviso(`Los archivos van a quedar en ${n}.`); pintarCarpeta(); })
          .catch((err) => aviso('No se pudo elegir la carpeta: ' + err.message, 'err'));
        return;
      }
      if (e.target.closest('#btnCarpQuitar')) {
        window.Archivo.olvidarCarpeta().then(() => { pintarCarpeta(); aviso('Vuelven a ir a Descargas.'); });
        return;
      }
      if (e.target.closest('#btnSyncYa') || e.target.closest('#btnSync')) { sincronizar(true); return; }
      if (e.target.closest('#btnSyncOlvidar')) {
        preguntar('Empezar de cero la sincronización',
          '<p>Se olvida lo que este equipo sabía de la otra. En la próxima sincronización se vuelve a preguntar con cuál quedarse.</p>'
          + '<p>No borra datos: sólo la memoria de la comparación.</p>', 'Olvidar')
          .then((si) => { if (si) { window.Sync.reiniciar(); pintarSync(); aviso('Listo, la próxima vez vuelve a preguntar.'); } });
        return;
      }
      if (e.target.closest('#btnFijarDef')) {
        const hay = D.hayDefecto();
        preguntar('Sobrescribir mis valores por defecto',
          `<p>Toda la configuración de esta pantalla queda guardada como tu punto de partida:
             horizonte, días a cubrir, turnos y plantas, vida útil, calendario, productos y diferenciados.</p>
           ${hay ? '<p>Se reemplazan los que tenías guardados.</p>' : ''}`, 'Sobrescribir')
          .then((si) => {
            if (!si) return;
            D.estado.params.guardadoEn = new Date().toISOString();
            D.guardarParams();
            const ok = D.fijarDefecto();
            const copia = D.guardarCopiaParams();
            pintarParametros();
            if (!ok) { aviso('No se pudo guardar: el almacenamiento está lleno.', 'err'); return; }
            /* El archivo va sólo si hay carpeta: sin ella caería en Descargas
               cada vez, y la copia del navegador ya quedó. */
            window.Archivo.carpeta().then(async (c) => {
              if (!c || !c.listo || !copia) {
                aviso('Guardados como tus valores por defecto, con copia de hoy.'); return;
              }
              const t = new Date(copia.en);
              const nombre = `Parametros_${D.aISO(t).replace(/-/g, '_')}_${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}.json`;
              const data = { tipo: 'parametros', version: VERSION, en: copia.en, params: copia.params };
              const r = await window.Archivo.guardar(new Blob([JSON.stringify(data)], { type: 'application/json' }), nombre);
              aviso('Guardados como tus valores por defecto, con copia de hoy' + donde(r) + '.');
            }).catch(() => aviso('Guardados como tus valores por defecto, con copia de hoy.'));
          });
        return;
      }
      if (e.target.closest('#btnVolverCopia')) {
        const c = D.copiasParams()[Number($('#selCopiaParam').value)];
        if (c) aplicarCopiaParams(c.params, cuandoCopia(c.en));
        return;
      }
      if (e.target.closest('#btnAbrirCopia')) { $('#fileCopiaParam').click(); return; }
      if (e.target.closest('#btnVolverDef')) {
        if (!D.hayDefecto()) { aviso('Todavía no has guardado valores propios.', 'err'); return; }
        preguntar('Volver a mis valores',
          '<p>La configuración regresa a la que guardaste. Los promedios y el historial no se tocan.</p>', 'Volver')
          .then((si) => {
            if (!si) return;
            D.estado.params = D.fusionarParams(D.misDefecto());
            D.guardarParams(); pintarParametros(); pintarProduccion();
            aviso('Volviste a tus valores por defecto.');
          });
        return;
      }
    });
    document.addEventListener('change', (e) => sinMoverse(() => cambioEnSync(e)));

    function cambioEnSync(e) {
      const S = window.Sync, id0 = e.target.id;
      if (id0 === 'chkPedExt' || id0 === 'inPedExtClave') {
        const X = window.PedidosExt;
        if (id0 === 'chkPedExt') X.fijar({ activo: e.target.checked });
        else X.fijar({ clave: e.target.value.trim() });
        if (X.activo()) leerPedidosExt();
        else { D.estado.pedidos = D.leerPedidosPropios(); refrescarTodo(); }
        pintarPedExt(); pintarSync();
        return;
      }
      if (id0 === 'chkSync') {
        S.setCfg('syncOn', e.target.checked ? '1' : '0');
        pintarSync();
        if (e.target.checked && S.clave()) sincronizar(true);
        return;
      }
      if (id0 === 'inSyncClave') {
        S.setCfg('syncClave', e.target.value.trim());
        pintarSync();
        aviso('Clave guardada en este equipo. Tiene que ser la misma en el otro.');
        return;
      }
      const F = window.Lector, id = e.target.id;
      if (id === 'modoLlave' || id === 'modoServidor') { F.setCfg('modo', id === 'modoLlave' ? 'llave' : 'servidor'); pintarLector(); return; }
      if (id === 'inKey') { F.setCfg('key', e.target.value.trim()); pintarLector(); aviso('Llave guardada en este dispositivo.'); return; }
      if (id === 'inUrl') { F.setCfg('url', e.target.value.trim()); pintarLector(); aviso('Dirección guardada.'); return; }
      if (id === 'inModelo') { F.setCfg('modelo', e.target.value.trim() || F.MODELO); return; }
      if (id === 'fileCopiaParam') {
        const f = e.target.files[0]; e.target.value = '';
        if (!f) return;
        f.text().then((txt) => {
          const d = JSON.parse(txt);
          /* Sirve una copia de parámetros o un respaldo completo: de este
             sólo se toman los parámetros. */
          const params = d && (d.tipo === 'parametros' || d.dias) ? d.params : null;
          if (!params) throw new Error('el archivo no trae parámetros de esta app');
          return aplicarCopiaParams(params, d.en || d.fecha ? cuandoCopia(d.en || d.fecha) : f.name);
        }).catch((err) => aviso('No se pudo abrir: ' + err.message, 'err'));
        return;
      }
      if (id !== 'fileRend') return;
      importar(e, async (libro) => {
        const { rend, n } = await X.leerRendimientos(libro);
        Object.entries(rend).forEach(([c, v]) => { if (D.estado.params.prod[c]) D.estado.params.prod[c].rend = v; });
        D.guardarParams(); pintarParametros();
        return `Rendimientos actualizados en ${n} claves.`;
      });
    }
  }

  /** Pide un texto en el mismo cuadro de diálogo de siempre. */
  function preguntarTexto(titulo, etiqueta, valor) {
    return preguntar(titulo,
      `<div class="campo"><label for="txtIn">${esc(etiqueta)}</label>
       <input type="text" id="txtIn" value="${esc(valor || '')}" style="min-width:240px"></div>`, 'Aceptar')
      .then((si) => (si ? ($('#txtIn') ? $('#txtIn').value.trim() : '') : null));
  }

  /**
   * Alta y cambio de clave. Renombrar arrastra la ficha, los promedios y todo
   * el historial, que es lo que hace falta cuando IN16 pasa a ser LS19B.
   */
  /**
   * El alta o la corrección de una presentación: el empaque con que el cliente
   * pide, y a qué clave del catálogo le pega para el cálculo de producción.
   *
   * `tras` se llama con el código guardado, para que quien la abrió desde la
   * captura pueda seguir con el pedido sin perder lo que ya tenía escrito.
   */
  function fichaPresentacion(cod, tras) {
    const P = D.estado.params;
    const p = cod ? (D.presentacionDe(cod) || { cod }) : { cod: '' };
    const nuevo = !D.presentacionDe(cod);
    const campo = (id, et, val, tipo = 'text', extra = '') =>
      `<div class="campo"><label for="${id}">${esc(et)}</label>
       <input type="${tipo}" id="${id}" value="${esc(val ?? '')}" ${extra} style="min-width:140px"></div>`;
    const claves = D.activos().map((x) => x.clave);
    preguntar(nuevo ? `Nueva presentación ${cod || ''}`.trim() : `Editar ${p.cod}`, `
      <div class="fila">
        ${campo('fsCod', 'Código', p.cod, 'text', nuevo ? '' : 'readonly')}
        ${campo('fsDesc', 'Descripción', p.desc || '')}
      </div>
      <div class="fila" style="margin-top:10px">
        ${campo('fsUxb', 'Unidades por bolsa', p.uxb ?? 1, 'number', 'min="1" step="1"')}
        ${campo('fsBxp', 'Bolsas por parrilla', p.bxp ?? '', 'number', 'min="0" step="1"')}
        <div class="campo"><label for="fsClave">Producto madre</label>
          <select id="fsClave" style="min-width:200px">
            <option value="">Ninguno — sólo se captura</option>
            ${claves.map((k) => `<option value="${esc(k)}" ${p.clave === k ? 'selected' : ''}>${esc(k)}${
              Number((P.prod[k] || {}).uxb) > 0 ? ` · bolsa de ${n0(P.prod[k].uxb)}` : ''}</option>`).join('')}
          </select></div>
        ${campo('fsEq', 'Equivalencia (opcional)', p.eq ?? '', 'number', 'min="0" step="0.0001"')}
      </div>
      <p class="dim" style="font-size:.84rem;margin:10px 2px 0">
        El <b>producto madre</b> es a qué clave del catálogo le pega el pedido para el cálculo de
        producción. La presentación no tiene sugerido propio: lo que se pida acá mueve el
        sugerido de esa clave. Con <b>Ninguno</b> el pedido se captura igual, sale en el resumen
        y se empaca, pero <b>no mueve el sugerido</b>.</p>
      <p class="dim" style="font-size:.84rem;margin:8px 2px 0">
        La <b>equivalencia</b> es cuántas bolsas de la madre vale una bolsa de ésta. En blanco se
        calcula sola, dividiendo las unidades por bolsa de acá entre las de la madre —si la madre
        las tiene puestas—; se escribe a mano sólo cuando esa división no dice la verdad.</p>`,
      nuevo ? 'Crear' : 'Guardar')
      .then((si) => {
        if (!si) return;
        const nueva = ($('#fsCod').value || '').trim();
        if (!nueva) { aviso('El código no puede quedar vacío.', 'err'); return; }
        if (nuevo && D.presentacionDe(nueva)) { aviso(`Ya existe la presentación ${nueva}.`, 'err'); return; }
        const num = (id) => {
          const v = String($(id).value).trim();
          const n = Number(v);
          return v === '' || !Number.isFinite(n) || n < 0 ? '' : n;
        };
        D.guardarPresentacion(nueva, {
          desc: ($('#fsDesc').value || '').trim(),
          uxb: Math.max(1, Number($('#fsUxb').value) || 1),
          bxp: num('#fsBxp') === '' ? 0 : num('#fsBxp'),
          clave: $('#fsClave').value || '',
          eq: num('#fsEq'),
        });
        pintarParametros(); pintarPedidos(); pintarProduccion();
        aviso(nuevo ? `${nueva} agregada.` : `${nueva} actualizada.`);
        if (typeof tras === 'function') tras(nueva);
      });
  }

  function fichaProducto(clave) {
    const P = D.estado.params;
    const c = clave ? P.prod[clave] : D.fichaDe({ clave: '', familia: 'SANDWICH', rend: 100, mult: 1, turnos: [] });
    const campo = (id, et, val, tipo = 'text', extra = '') =>
      `<div class="campo"><label for="${id}">${esc(et)}</label>
       <input type="${tipo}" id="${id}" value="${esc(val)}" ${extra} style="min-width:150px"></div>`;
    preguntar(clave ? `Editar ${clave}` : 'Agregar producto', `
      <div class="fila">
        ${campo('fpClave', 'Clave', c.clave || '')}
        <div class="campo"><label for="fpFam">Familia</label>
          <select id="fpFam" style="min-width:170px">
            ${D.FAMILIAS.map((f) => `<option value="${f.id}" ${c.familia === f.id ? 'selected' : ''}>${esc(f.nombre)}</option>`).join('')}
          </select></div>
        ${campo('fpUni', 'Unidad de medida', c.unidad || 'bolsas')}
      </div>
      <div class="fila" style="margin-top:10px">
        ${campo('fpRend', 'Rendimiento (por QQ)', c.rend, 'number', 'min="1" step="1"')}
        ${campo('fpMult', 'Múltiplo de producción (QQ)', c.mult, 'number', 'min="0" step="0.01"')}
        ${campo('fpCod', 'Código', c.codigo ?? '')}
        ${campo('fpUxb', 'Unidades por bolsa', c.uxb ?? '', 'number', 'min="0" step="1"')}
      </div>
      <p class="dim" style="font-size:.84rem;margin:8px 2px 0">
        <b>Unidades por bolsa</b> le da escala a la bolsa de esta clave, para poder convertir
        contra ella la de cada presentación: si el cliente pide en bolsas de doce y la clave se
        produce en bolsas de seis, cada bolsa pedida vale dos. En blanco, cada presentación vale
        una bolsa, que es como se contaba antes.</p>
      <div class="fila" style="margin-top:10px">
        ${D.PLANTAS.map((x) => `<label class="sw"><input type="checkbox" data-fppl="${x.id}"
          ${(c.plantas || {})[x.id] ? 'checked' : ''}> Se produce en ${esc(x.nombre)}</label>`).join('')}
      </div>
      <div class="fila" style="margin-top:10px">
        ${campo('fpMax', 'Máximo QQ al día', c.maxDia ?? '', 'number', 'min="0" step="0.5"')}
        <div class="campo"><label for="fpRep">Reparto entre sus turnos</label>
          <select id="fpRep" style="min-width:150px">
            <option value="cascada" ${c.reparto !== 'porcentaje' ? 'selected' : ''}>Por orden</option>
            <option value="porcentaje" ${c.reparto === 'porcentaje' ? 'selected' : ''}>Por porcentaje</option>
          </select></div>
      </div>
      ${(c.turnos || []).length ? `<div class="fila" style="margin-top:10px">
        ${(c.turnos || []).map((t) => `<div class="campo">
          <label for="fpPeso_${t}">% en ${esc((D.turnoPorId[t] || {}).nombre || t)}</label>
          <input type="number" id="fpPeso_${t}" data-fppeso="${t}" min="0" step="1"
            value="${Number((c.pesos || {})[t]) || ''}" style="width:104px"></div>`).join('')}
      </div>
      <p class="dim" style="font-size:.84rem;margin:8px 2px 0">
        Los porcentajes sólo se usan con el reparto «por porcentaje». No hace falta que sumen
        100: lo que importa es la proporción entre ellos.</p>` : ''}
      <p class="dim" style="font-size:.84rem;margin:12px 2px 0">
        Los topes de producción salen de los turnos: marca abajo, en la tabla de productos, cuáles turnos pueden hacerla.
        ${clave ? 'Al cambiar la clave se renombra también en los promedios y en todo el historial.' : ''}</p>`,
      clave ? 'Guardar' : 'Agregar')
      .then((si) => {
        if (!si) return;
        const nueva = ($('#fpClave').value || '').trim().toUpperCase();
        if (!nueva) { aviso('La clave no puede quedar vacía.', 'err'); return; }
        if (nueva !== clave && P.prod[nueva]) { aviso(`Ya existe la clave ${nueva}.`, 'err'); return; }
        const ficha = {
          ...(clave ? c : D.fichaDe({ clave: nueva, familia: $('#fpFam').value, rend: 100, mult: 1, turnos: [] })),
          clave: nueva,
          familia: $('#fpFam').value,
          unidad: ($('#fpUni').value || 'bolsas').trim(),
          rend: Math.max(1, Number($('#fpRend').value) || 1),
          mult: Math.max(0, Math.round((Number($('#fpMult').value) || 0) * 100) / 100),
          codigo: ($('#fpCod').value || '').trim() || null,
          plantas: Object.fromEntries(D.PLANTAS.map((x) =>
            [x.id, $(`[data-fppl="${x.id}"]`).checked])),
          maxDia: Number($('#fpMax').value) > 0 ? Number($('#fpMax').value) : null,
          uxb: Number($('#fpUxb').value) > 0 ? Math.round(Number($('#fpUxb').value)) : null,
          reparto: $('#fpRep').value === 'porcentaje' ? 'porcentaje' : 'cascada',
          pesos: Object.fromEntries([...document.querySelectorAll('[data-fppeso]')]
            .map((i) => [i.dataset.fppeso, Number(i.value) || 0])
            .filter(([, v]) => v > 0)),
        };
        if (!Object.values(ficha.plantas).some(Boolean)) ficha.plantas.Z18 = true;
        if (clave && nueva !== clave) renombrar(clave, nueva);
        P.prod[nueva] = ficha;
        if (!P.catalogo.includes(nueva)) P.catalogo.push(nueva);
        P.quitados = (P.quitados || []).filter((x) => x !== nueva);
        D.guardarParams(); D.guardarProm(); D.guardarDias();
        pintarParametros();
        aviso(clave ? (nueva !== clave ? `${clave} ahora es ${nueva}.` : `${nueva} actualizado.`) : `${nueva} agregado.`);
      });
  }

  /** Arrastra una clave vieja a la nueva en catálogo, promedios e historial. */
  function renombrar(viejo, nuevo) {
    const P = D.estado.params;
    P.catalogo = P.catalogo.map((x) => (x === viejo ? nuevo : x));
    if (!P.quitados.includes(viejo)) P.quitados.push(viejo);
    P.quitados = P.quitados.filter((x) => x !== nuevo);
    delete P.prod[viejo];
    (P.diferenciados || []).forEach((d) => {
      if (d.destino === viejo) d.destino = nuevo;
      d.partes.forEach((x) => { if (x.clave === viejo) x.clave = nuevo; });
    });
    if (D.estado.prom[viejo]) { D.estado.prom[nuevo] = D.estado.prom[viejo]; delete D.estado.prom[viejo]; }
    Object.values(D.estado.dias).forEach((r) => {
      D.migrar(r);
      ['invPM', 'stockAyer', 'prodAyer', 'turnos', 'calc', 'prodImport'].forEach((k) => {
        const o = r[k];
        if (o && o[viejo] !== undefined) { o[nuevo] = o[viejo]; delete o[viejo]; }
      });
    });
  }

  async function importar(e, fn) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    espera(true, `Leyendo ${f.name}…`);
    try { aviso(await fn(await X.abrir(f), f)); }
    catch (err) { aviso('No se pudo leer: ' + err.message, 'err'); }
    finally { espera(false); }
  }

  // ---------- instalación ----------
  function instalacion() {
    const btn = $('#btnInstalar');
    let ev = null;
    const puesta = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const refrescar = () => { btn.hidden = puesta(); };
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; refrescar(); });
    window.addEventListener('appinstalled', () => { ev = null; refrescar(); aviso('App instalada.'); });
    btn.onclick = async () => {
      if (ev) { const g = ev; ev = null; try { g.prompt(); await g.userChoice; } catch (_) {} refrescar(); return; }
      const ua = navigator.userAgent;
      const pasos = /iPhone|iPad|iPod/.test(ua)
        ? 'Toca Compartir y elige “Añadir a pantalla de inicio”.'
        : /Android/.test(ua)
          ? 'Abre el menú de tres puntos y elige “Instalar aplicación”.'
          : 'Busca el ícono de instalar en la barra de direcciones, o el menú del navegador.';
      preguntar('Instalar la app', `<p>${pasos}</p>`, 'Entendido');
    };
    refrescar();
  }

  /* Volver al app después de un rato es justo cuando conviene traer lo que el
     otro equipo dejó. Como ya no sube nada si nada cambió, mirar seguido no
     cuesta escrituras. */
  let ultimoFoco = Date.now();
  function vigilarFoco() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimoFoco < 120000) return;
      ultimoFoco = Date.now();
      if (window.Sync.activo()) sincronizar(false);
    });
  }

  /* Centro de Control. Ahí la app corre dentro de un marco y el navegador le
     da un almacenamiento aparte: no ve la clave ni los datos de la app abierta
     sola. Sin clave, lo que se capture ahí se quedaría sólo en ese marco, así
     que se muestra un aviso fijo hasta que se encienda la sincronización.
     Además, cambiar de app dentro del centro no dispara visibilitychange
     (el marco sigue abierto): el centro manda 'cc:mostrar' cada vez que
     vuelve a mostrar esta app, y con eso se trae lo último. */
  const EMBEBIDA = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
  function avisoCentro() {
    let b = document.getElementById('avisoCentro');
    const falta = EMBEBIDA && !window.Sync.activo();
    if (!falta) { if (b) b.remove(); return; }
    if (b) return;
    b = document.createElement('div');
    b.id = 'avisoCentro';
    b.setAttribute('role', 'alert');
    b.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;max-width:calc(100% - 24px);padding:10px 12px 10px 16px;border-radius:12px;background:#3a2a06;border:1px solid #f5b301;color:#ffe9a8;font-size:13px;line-height:1.4;box-shadow:0 6px 24px rgba(0,0,0,.35)';
    b.innerHTML = '<span>Sincronización apagada dentro del Centro de Control. Lo que captures aquí no llegará a tus otros equipos.</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Activar';
    btn.style.cssText = 'flex:none;padding:7px 14px;border-radius:8px;border:0;background:#f5b301;color:#2a1d00;font-weight:600;cursor:pointer';
    btn.onclick = () => window.irA('param');
    b.appendChild(btn);
    document.body.appendChild(b);
  }
  let ultimoCentro = 0;
  /* Pedidos desde la app Pedidos (js/pedidosext.js): se leen al abrir, al
     volver a la app y cuando Pedidos cambia algo en este mismo equipo. */
  async function leerPedidosExt() {
    if (!window.PedidosExt.activo()) return;
    await window.PedidosExt.refrescar();
    refrescarTodo();
    pintarPedExt();
  }
  function pintarPedExt() {
    const el = $('#estadoPedExt'); if (!el) return;
    const X = window.PedidosExt, s = X.estado;
    el.innerHTML = !X.activo() ? 'Apagado: los pedidos se capturan aquí, en la pestaña Pedidos.'
      : (s.error ? `<span style="color:var(--danger,#e66)">${esc(s.error)}</span> · ` : '')
        + `${n0(Object.keys(D.estado.pedidos || {}).length)} pedidos tomados de ${esc(s.origen || '—')}`
        + (s.ultima ? ` · última lectura ${new Date(s.ultima).toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' })}` : '');
  }
  function vigilarPedidosExt() {
    let ultimo = 0;
    const leer = () => { if (Date.now() - ultimo < 15000) return; ultimo = Date.now(); leerPedidosExt(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') leer(); });
    window.addEventListener('message', (ev) => { if (ev.data && ev.data.tipo === 'cc:mostrar') leer(); });
    window.addEventListener('storage', (ev) => { if (ev.key === 'pedpana.col') { ultimo = 0; leer(); } });
    leerPedidosExt();
  }

  function escucharCentro() {
    window.addEventListener('message', (ev) => {
      if (!ev.data || ev.data.tipo !== 'cc:mostrar') return;
      avisoCentro();
      if (!window.Sync.activo()) return;
      if (Date.now() - ultimoCentro < 15000) return;   // cambiar de app varias veces seguidas no repite la lectura
      ultimoCentro = Date.now();
      ultimoFoco = Date.now();
      sincronizar(false);
    });
  }

  /* Al abrir: se mira si este despliegue sabe sincronizar y, si está encendida,
     se hace una pasada para arrancar con lo último. */
  async function arrancarSync() {
    const S = window.Sync;
    try {
      const d = await S.disponible();
      ui.syncHay = !!d.hay;
      if (d.hay && d.ok && S.cfg('syncOn') === '' && !S.clave()) {
        /* Hay módulo pero nunca se configuró: se deja apagada y se avisa
           una sola vez, sin estorbar. */
        S.setCfg('syncOn', '0');
      }
    } catch (_) { ui.syncHay = false; }
    pintarSync();
    if (S.activo()) sincronizar(false);
  }

  /* Promedios de venta automáticos: cuando Documentos calcula los de los crudos semanales (o llegan de la
     nube de Pedidos) se aplican solos y se avisa aquí y en Promedios. */
  function vigilarPromedios() {
    const PC = window.PromCrudos; if (!PC || !PC.autoAplicar) return;
    let corriendo = false, ultimo = 0;
    const revisar = async (sinTraer) => {
      if (corriendo) return; corriendo = true;
      try {
        const inf = await PC.autoAplicar(sinTraer);
        if (inf) {
          aviso(`Promedio de venta aplicado: venta del ${D.fechaCorta(inf.desde)} al ${D.fechaCorta(inf.hasta)}, ${inf.cambian} claves cambiaron. Se puede deshacer en Promedios.`);
          if (ui.tab === 'prom') pintarPromedios(); if (ui.tab === 'prod') pintarProduccion();
        }
      } catch (_) {} finally { corriendo = false; }
    };
    setTimeout(() => revisar(false), 3000);
    window.addEventListener('storage', (e) => { if (e.key === 'rz.promCrudos') revisar(true); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - ultimo > 60000) { ultimo = Date.now(); revisar(false); } });
  }

  /* Para Tendencias › Precisión (mismo origen dentro del Centro): lo que se calculó y lo que se contó cada
     día guardado, por clave, y qué código del historial de ventas va en cada clave. Se publica al abrir y
     cada vez que se guarda el día. */
  function publicarPrecision() {
    try {
      const P = D.estado.params, dias = {}, lim = D.sumarDias(D.hoyISO(), -200);
      Object.entries(D.estado.dias || {}).forEach(([f, r]) => {
        if (f < lim || !r) return;
        const m = {};
        D.claves().forEach((c) => {
          const k = (r.calc || {})[c], inv = r.invPM ? r.invPM[c] : null;
          const dec = Object.values((r.turnos || {})[c] || {}).reduce((a, b) => a + (Number(b) || 0), 0);
          if (!k && (inv == null || inv === '')) return;
          m[c] = [k ? k.promDia : null, k ? k.sugeridoQQ : null, dec || 0, k ? k.teoricoHoy : null, k ? k.teoricoManana : null, inv == null || inv === '' ? null : Number(inv)];
        });
        if (Object.keys(m).length) dias[f] = m;
      });
      const claves = {};
      D.claves().forEach((c) => { const pol = C.politica(P, c), fi = D.fichaPorClave(c) || {}; claves[c] = { nombre: fi.nombre || fi.descripcion || '', colchon: pol.colchon, cobMax: pol.cobMax, activo: fi.activo !== false }; });
      const mapa = {}, PC = window.PromCrudos, g = PC ? PC.guardado() || {} : {};
      const cods = new Set([...Object.keys((g.prom || {}).porCodigo || {}), ...Object.keys(((window.RZEventos && RZEventos.datos()) || {}).bases || {})]);
      if (PC) cods.forEach((cod) => { const c = PC._claveDe(cod, g.madres); if (c) mapa[cod] = c; });
      localStorage.setItem('rz.prodHist', JSON.stringify({ v: 1, actualizado: new Date().toISOString(), claves, mapa, dias }));
    } catch (_) {}
  }
  window.addEventListener('prod-guardado', () => setTimeout(publicarPrecision, 200));

  // ---------- arranque ----------
  function iniciar() {
    $('#badgeVer').textContent = VERSION;
    if (window.RZEventos && window.PromCrudos) {
      const mapear = () => { const g = window.PromCrudos.guardado() || {}; window.RZEventos.setMapa((cod) => window.PromCrudos._claveDe(cod, g.madres)); };
      mapear();
      window.addEventListener('rz-eventos-cambio', () => { mapear(); if (ui.tab === 'prod') sinMoverse(pintarProduccion); });
    }
    window.ProdUI = { fecha: () => ui.fecha, tab: () => ui.tab, repintar: () => { if (ui.tab === 'prod') pintarProduccion(); } };
    vigilarPromedios();
    setTimeout(publicarPrecision, 4000);
    enlazar(); instalacion(); autodetectarLector(); arrancarSync(); vigilarFoco(); escucharCentro(); vigilarPedidosExt();
    let t = 'prod';
    try { t = localStorage.getItem('panprod_tab') || 'prod'; } catch (_) {}
    window.irA(['prod', 'inv', 'ped', 'hist', 'prom', 'param'].includes(t) ? t : 'prod');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
