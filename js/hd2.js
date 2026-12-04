/* Tarjeta 5HD2 (pestaña Cálculos): cuántas bolsas de 5HD2 hay que fechar para el empaque PM.

   Todo en bolsas; la parrilla lleva las bolsas de la tabla madre (Rendimientos, 18).
     Total (OH)     = Cierre + Emp PM                 (se escriben: parrillas + bolsas sueltas)
     Teórico cierre = OH − Rutas AM − CEDI − Rutas PM  → a parrillas, al entero más cercano
     Lunes a jueves = teórico − meta (60 parrillas, se cambia en su casilla)
     Viernes        = teórico − venta promedio de sábado, lunes y martes (4 semanas, salidas de
                      bodega = rutas + CEDI, del Historial de ventas), cada una en parrillas
   El resultado, si sale negativo, se lleva al múltiplo de 5 más cercano y se pasa a bolsas: es lo
   que se imprime. Sábado y domingo no se imprime esta bolsa.

   De dónde salen Rutas AM, Rutas PM y CEDI (siempre se pueden escribir encima):
     - Resumen Rutas deja en este equipo lo que salió hoy por código en la carga AM y en la PM
       (rz.rutas.hoy) y el promedio de las últimas 4 semanas por día de la semana (rz.rutas.promDow).
     - Entregas a CEDI deja lo que se decidió enviar en el cálculo abierto hoy (rz.cedi.hoy) y el
       promedio por día de la semana de los envíos cerrados (rz.cedi.promDow). */
(function () {
  'use strict';
  const D = window.Datos;
  const CLAVE = '5HD2';
  const META = 60;
  const lsJ = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
  const num = (v) => { const n = Number(String(v == null ? '' : v).replace(/[\s,]/g, '')); return Number.isFinite(n) ? n : 0; };
  const vacio = (v) => String(v == null ? '' : v).trim() === '';
  const dow = (f) => new Date(f + 'T12:00:00').getDay();
  const sumar = (f, n) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const al5 = (n) => Math.round(n / 5) * 5 || 0;

  function bxp() { try { return (window.RZRend && window.RZRend.bxp(CLAVE)) || 18; } catch (_) { return 18; } }
  const cfg = () => window.Secundarios.cfg();
  const meta = () => { const v = Number(cfg().hd2Meta); return v > 0 ? v : META; };
  function ponerMeta(v) { const n = Number(v); if (String(v).trim() === '' || !(n > 0)) delete cfg().hd2Meta; else cfg().hd2Meta = n; D.guardarParams(); }

  /** Lo escrito, del día de la tarjeta (otro día = en blanco). */
  function datos(fecha) {
    const s = window.Secundarios.leer().hd2;
    return s && s.fecha === fecha ? s : { fecha };
  }
  function escribir(fecha, campo, v) {
    const S = window.Secundarios, todo = S.leer();
    const h = todo.hd2 && todo.hd2.fecha === fecha ? { ...todo.hd2 } : { fecha };
    if (vacio(v)) delete h[campo]; else h[campo] = String(v).trim();
    todo.hd2 = h; S.grabar(todo);
  }

  /** Rutas AM / PM y CEDI que trae el equipo: del día, si no el promedio de ese día de la semana. */
  function fuentes(fecha) {
    const w = dow(fecha), out = {};
    const rh = lsJ('rz.rutas.hoy'), rp = lsJ('rz.rutas.promDow');
    ['am', 'pm'].forEach((k) => {
      const T = k.toUpperCase();
      if (rh && rh.dia === fecha && (k === 'am' ? rh.hayAM : rh.hayPM)) out[k] = { v: num((rh[k] || {})[CLAVE]), de: `crudo ${T} de hoy` };
      else {
        const x = rp && rp.dow && rp.dow[w];
        out[k] = x ? { v: num((x[k] || {})[CLAVE]), de: `prom. ${x.n} ${DIAS[w]}`, prom: true } : { v: null, de: `sin crudo ${T} ni promedio` };
      }
    });
    const ch = lsJ('rz.cedi.hoy'), cp = lsJ('rz.cedi.promDow');
    if (ch && ch.calc === fecha) out.cedi = { v: num((ch.items || {})[CLAVE]), de: 'cálculo de hoy' };
    else if (cp && cp.dias && cp.dias[fecha]) out.cedi = { v: num(cp.dias[fecha][CLAVE]), de: 'envíos cerrados ese día' };
    else {
      const x = cp && cp.dow && cp.dow[w];
      out.cedi = x ? { v: num((x.items || {})[CLAVE]), de: `prom. ${x.n} ${DIAS[w]}`, prom: true } : { v: null, de: 'sin cálculo ni promedio' };
    }
    return out;
  }

  /* Venta promedio (bolsas) de los días que cubre el viernes, con caché por fecha. */
  const VIE = [['sab', 1, 'Sábado'], ['lun', 3, 'Lunes'], ['mar', 4, 'Martes']];
  const cache = {};
  function ventasViernes(fecha, listo) {
    if (cache[fecha]) return cache[fecha];
    const RV = window.RZVentas;
    if (!RV) return (cache[fecha] = { error: 'El historial de ventas no cargó. Abre la app desde el Centro de Control.' });
    cache[fecha] = { cargando: true };
    Promise.all(VIE.map(([, n]) => RV.promedioDia({ claves: { [CLAVE]: 1 }, fecha: sumar(fecha, n), semanas: 4, antesDe: fecha, areas: ['d', 'dc', 'do'] })))
      .then((r) => { cache[fecha] = { r }; listo && listo(); })
      .catch((e) => { cache[fecha] = { error: String(e.message || e) }; listo && listo(); });
    return cache[fecha];
  }

  /** La tarjeta resuelta. */
  function calcular(fecha, listo) {
    const u = bxp(), d = datos(fecha), F = fuentes(fecha), w = dow(fecha);
    const cierre = num(d.cierreP) * u + num(d.cierreB);
    const emp = num(d.empP) * u + num(d.empB);
    const oh = cierre + emp;
    const efectivo = (k) => (vacio(d[k]) ? (F[k].v == null ? 0 : F[k].v) : num(d[k]));
    const am = efectivo('am'), cedi = efectivo('cedi'), pm = efectivo('pm');
    const teo = oh - am - cedi - pm;
    const teoP = Math.round(teo / u);
    const res = { fecha, w, dia: DIAS[w], u, d, F, cierre, emp, oh, am, cedi, pm, teo, teoP, meta: meta(), hayDatos: oh > 0 };

    res.lj = null; res.vie = null;
    if (w >= 1 && w <= 4) {
      const x = teoP - res.meta, r = al5(x);
      res.lj = { x, r, bolsas: r < 0 ? -r * u : 0 };
    } else if (w === 5) {
      const V = ventasViernes(fecha, listo);
      const dias = VIE.map(([k, n, nombre], i) => {
        const auto = V.r ? V.r[i] : null;
        const bol = vacio(d['v' + k]) ? (auto && auto.prom != null ? auto.prom : null) : num(d['v' + k]);
        return { k, nombre, fecha: sumar(fecha, n), auto, bolsas: bol, parr: bol == null ? null : Math.round(bol / u), escrito: !vacio(d['v' + k]) };
      });
      const listos = dias.every((x) => x.parr != null);
      const x = listos ? teoP - dias.reduce((a, b) => a + b.parr, 0) : null, r = x == null ? null : al5(x);
      res.vie = { dias, cargando: !!V.cargando, error: V.error || '', x, r, bolsas: r != null && r < 0 ? -r * u : 0 };
    }
    res.imprimir = res.lj ? res.lj.bolsas : res.vie ? res.vie.bolsas : 0;
    return res;
  }

  window.Hd2 = { CLAVE, META, calcular, escribir, ponerMeta, fuentes, DIAS, al5, limpiarCache: () => { Object.keys(cache).forEach((k) => delete cache[k]); } };
})();
