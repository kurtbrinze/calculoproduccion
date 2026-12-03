/* Cálculos secundarios de inventario.

   Son las tablas sueltas de la pestaña INV_PM del libro: conversiones de
   parrillas y perchas a unidades o bolsas que sirven para decidir algo en el
   momento —qué empacar, qué falta del pedido de BELCA— y se apuntan a mano en
   otro reporte.

   No tocan nada. No entran al inventario, ni a la producción, ni al historial,
   ni viajan a la tablet: se guardan sólo en este equipo para que una recarga a
   media captura no borre el trabajo, y el botón de limpiar los deja en cero.

   Quedaron fuera del libro las tablas que sólo servían para completar el
   conteo —CZ3 FREDY, Massella Granda y las filas de Esp_Dulce que salían de
   Toma_Inv—, porque eso ahora lo hace la lectura de la foto del INV PM. */
(function () {
  'use strict';
  const D = window.Datos;

  const r2 = (n) => Math.round(n * 100) / 100;

  /* El S11T va a 21 bolsas por parrilla, el mismo número con que el app ya lo
     mete en el inventario de S11. El aviso salta a las cinco parrillas o menos,
     que es cuando ya no alcanza para el día. */
  const POR_PARRILLA_S11T = 21;
  const TOPE_S11T = 5;
  const num = (v) => {
    const n = Number(String(v == null ? '' : v).replace(/[\s,]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  /* Cada tabla declara sus filas y de qué se componen. `campos` son las
     casillas que se escriben; el resto sale de `calc`. */
  const BASE = [
    {
      id: 'esp',
      nombre: 'Especiales y dulces',
      nota: 'Parrillas por lo que lleva cada una, más los panes sueltos.',
      cols: [
        { k: 'clave', t: 'Clave', ancho: 'l' },
        { k: 'parr', t: 'Parrillas', entra: true },
        { k: 'uni', t: 'Panes sueltos', entra: true },
        { k: 'total', t: 'Total unidades', fuerte: true },
      ],
      filas: [
        /* El S11T no se escribe: viene del conteo de la tarde del día
           anterior. No es una clave del catálogo —es una parte del cálculo de
           S11, que es `S11 + S11T × 21`—, así que lo único que lo guarda es la
           lectura cruda de la hoja. De ahí se trae. */
        { id: 'S11T',  clave: 'S11T',        por: 21, auto: 'parr' },
        /* SR16 es la misma pieza que S16 con otra marca: va a 12 por parrilla
           igual, y se cuenta aparte porque de ahí sale cuánto empacar de esa
           marca. Se escribe acá y se ve también en la tarjeta de S16 total. */
        { id: 'S16',   clave: 'S16' },
        { id: 'SR16',  clave: 'SR16' },
        { id: 'LS19B', clave: 'LS19B' },
        { id: '5HD2',  clave: '5HD2' },
        { id: '5HD2P', clave: '5HD2', etiqueta: '5HD2 Emp PM' },
      ],
      /* La suma de las dos presentaciones de 5HD2, que es la que se apunta. */
      pies: [{ id: 'tot5HD2', t: 'TOTAL 5HD2', de: ['5HD2', '5HD2P'], k: 'total' }],
      calc: (f, v) => ({ total: r2(num(v.parr) * f.por + num(v.uni)) }),
    },
    {
      id: 's16',
      nombre: 'S16 total',
      nota: 'Las dos marcas se escriben arriba, en Especiales y dulces, y acá se suman. '
        + 'S16 y SR16 van a 12 por parrilla.',
      cols: [
        { k: 'clave', t: 'Clave', ancho: 'l' },
        { k: 'parr', t: 'Parrillas', entra: true },
        { k: 'uni', t: 'Panes sueltos', entra: true },
        { k: 'total', t: 'Unidades disponibles', fuerte: true },
      ],
      filas: [
        { id: 'S16',  clave: 'S16',  por: 12, espejo: { tabla: 'esp', fila: 'S16' } },
        { id: 'SR16', clave: 'SR16', por: 12, espejo: { tabla: 'esp', fila: 'SR16' } },
      ],
      pies: [{ id: 'totS16', t: 'Total', de: ['S16', 'SR16'], k: 'total' }],
      calc: (f, v) => ({ total: r2(num(v.parr) * f.por + num(v.uni)) }),
    },
    {
      id: 'pl1',
      nombre: 'PL1 (0034)',
      nota: 'Las cinco presentaciones llevadas a equivalente de 15PL1.',
      cols: [
        { k: 'clave', t: 'Clave', ancho: 'l' },
        { k: 'parr', t: 'Parrillas', entra: true },
        { k: 'bolsas', t: 'Bolsas', entra: true },
        { k: 'uni', t: 'Unidades' },
        { k: 'total', t: '= 15PL1', fuerte: true },
      ],
      filas: [
        { id: 'PL1T',   clave: 'PL1T',   modo: 'parr', por: 64 },
        { id: '15PL1',  clave: '15PL1',  modo: 'mixto', porParr: 6, porBolsa: 15 },
        { id: 'PL1U',   clave: 'PL1U',   modo: 'parr', por: 60 },
        { id: '15PL1U', clave: '15PL1U', modo: 'mixto', porParr: 4, porBolsa: 15 },
        { id: '8PL1',   clave: '8PL1',   modo: 'parr', por: 8 * 18 },
      ],
      pies: [{ id: 'totPL1', t: 'Total', de: '*', k: 'total' }],
      calc: (f, v) => {
        const uni = f.modo === 'parr'
          ? num(v.parr) * f.por
          : (num(v.parr) * f.porParr * f.porBolsa) + (num(v.bolsas) * f.porBolsa);
        return { uni: r2(uni), total: r2(uni / 15) };
      },
    },
    {
      id: 'mg',
      nombre: 'Magdalenas (0414)',
      nota: 'MG4D a 5 por parrilla y MGND a 8.',
      cols: [
        { k: 'clave', t: 'Clave', ancho: 'l' },
        { k: 'parr', t: 'Parrillas', entra: true },
        { k: 'uni', t: 'Sueltas', entra: true },
        { k: 'total', t: 'Unidades disponibles', fuerte: true },
      ],
      filas: [
        { id: 'MG4D', clave: 'MG4D', por: 5 },
        { id: 'MGND', clave: 'MGND', por: 8 },
      ],
      pies: [{ id: 'totMG', t: 'Total', de: '*', k: 'total' }],
      calc: (f, v) => ({ total: r2(num(v.parr) * f.por + num(v.uni)) }),
    },
  ];

  /* ---------- BELCA ----------
     Dos unidades de parrilla distintas y es a propósito: lo que ya está
     preparado va en parrillas del cliente —el 10HM5 le lleva 9 bolsas—, y lo
     que falta se convierte a parrillas de inventario —8 bolsas—, que son las
     que hay que bajar al día siguiente para terminar el pedido. */
  const BELCA = [
    { id: 'PM3', clave: '10PM3', cliente: 6, bodega: 6 },
    { id: 'HM5', clave: '10HM5', cliente: 9, bodega: 8 },
  ];

  function calcBelca(v) {
    return BELCA.map((f) => {
      const d = v[f.id] || {};
      const listo = r2(num(d.parr) * f.cliente + num(d.bolsas));
      const pedido = num(d.oc);
      const falta = r2(Math.max(0, pedido - listo));
      const parrFalta = Math.floor(falta / f.bodega);
      return {
        ...f,
        parr: num(d.parr), bolsas: num(d.bolsas), oc: pedido,
        listo, falta,
        /* El pedido en parrillas del cliente, que son en las que se entrega:
           las enteras, las bolsas que sobran, y cuántas parrillas ocupa en
           total —las sueltas también van en una, aunque vaya a medias—. */
        pedParr: Math.floor(pedido / f.cliente),
        pedSueltas: r2(pedido - Math.floor(pedido / f.cliente) * f.cliente),
        pedParrTot: Math.ceil(pedido / f.cliente),
        parrFalta, sueltasFalta: r2(falta - parrFalta * f.bodega),
        /* Parrillas enteras a bajar de bodega: media parrilla no se baja. */
        pedir: Math.ceil(falta / f.bodega),
      };
    });
  }

  /* ---------- CZ3 / CZ5 (0134) ----------
     Las perchas de CZ3 se escriben en bolsas y la parrilla sale de bolsas×12.
     La producción de la tarde entra en quintales: la hace el turno de Byron o
     Julio que esa semana esté en la tarde, y se convierte con el rendimiento
     de CZ3. */
  const PERCHA = 12;
  const CZ3_POR_PERCHA = 720;

  function calcCz(v, fecha) {
    const parr20 = num(v.parr20);
    const b20 = r2(parr20 * 6);

    const ohBolsas = num(v.ohBolsas);
    const ohParr = r2(ohBolsas * PERCHA);

    const rend = Number((D.estado.params.prod.CZ3 || {}).rend) || 1550;
    const turnoPM = D.turnoRotandoEn('PM', fecha);
    const prodQQauto = turnoPM
      ? r2(Number(((D.registro(fecha).turnos || {}).CZ3 || {})[turnoPM]) || 0) : 0;
    const puesto = v.prodQQ;
    const manual = puesto !== '' && puesto !== null && puesto !== undefined;
    const prodQQ = manual ? num(puesto) : prodQQauto;
    const prodBolsas = r2((prodQQ * rend) / CZ3_POR_PERCHA);

    const total = r2(ohBolsas + prodBolsas);
    /* `cz5Bolsas` conserva el nombre de la llave para no perder lo ya escrito;
       en pantalla la unidad es percha, que es como se cuenta el CZ5. */
    const cz5Bolsas = num(v.cz5Bolsas);
    const cz5Parr = r2(cz5Bolsas * PERCHA);
    const quedan = r2(total - cz5Bolsas);
    const empacar = num(v.empacar);
    const libres = r2(quedan - empacar);

    return {
      parr20, b20,
      ohBolsas, ohParr,
      prodQQ, prodBolsas, prodQQauto, manual,
      turnoPM: turnoPM ? (D.turnoPorId[turnoPM] || {}).nombre || turnoPM : null,
      rend,
      total, cz5Bolsas, cz5Parr, quedan, empacar, libres,
    };
  }

  /* ---------- Configuración: qué productos lleva cada tabla y el orden de las tarjetas ----------
     Se guarda en los parámetros (viaja a la tablet). Las tablas de «parrillas × lo que lleva +
     sueltos» (Especiales y dulces, Magdalenas) aceptan agregar y quitar productos. Las bolsas
     por parrilla salen de la tabla madre del Centro (Rendimientos y capacidades) cuando la fila
     no trae un número propio. */
  const EDITABLES = ['esp', 'mg'];
  const cfg = () => (D.estado.params.secCfg = D.estado.params.secCfg || {});
  const guardarCfg = () => D.guardarParams();
  const porDe = (f) => {
    if (f.por) return Number(f.por);
    try { const v = window.RZRend && window.RZRend.bxp(f.clave); if (v) return v; } catch (_) {}
    return 1;
  };
  function tablas() {
    const c = cfg();
    const out = BASE.map((t0) => {
      let filas = EDITABLES.includes(t0.id) && Array.isArray((c.filas || {})[t0.id]) ? c.filas[t0.id] : t0.filas;
      filas = filas.map((f) => ({ ...f, por: f.auto ? f.por : porDe(f) }));
      return { ...t0, filas, editable: EDITABLES.includes(t0.id) };
    });
    /* La de S16 suma las dos marcas que se escriben arriba: sólo las que sigan allá. */
    const esp = out.find((x) => x.id === 'esp'), s16 = out.find((x) => x.id === 's16');
    if (esp && s16) s16.filas = s16.filas.filter((f) => esp.filas.some((x) => x.id === f.espejo.fila))
      .map((f) => ({ ...f, por: esp.filas.find((x) => x.id === f.espejo.fila).por }));
    out.forEach((t) => {
      const t0 = BASE.find((x) => x.id === t.id);
      t.pies = (t0.pies || []).filter((pie) => pie.de === '*' || pie.de.every((id) => t.filas.some((f) => f.id === id)));
    });
    return out;
  }
  function orden() {
    const ids = BASE.map((t) => t.id), o = (cfg().orden || []).filter((x) => ids.includes(x));
    return o.concat(ids.filter((x) => !o.includes(x)));
  }
  function mover(id, paso) {
    const o = orden(), i = o.indexOf(id), j = i + paso;
    if (i < 0 || j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; cfg().orden = o; guardarCfg();
  }
  function agregarFila(tablaId, clave, por, etiqueta) {
    const t = tablas().find((x) => x.id === tablaId); if (!t || !t.editable) return 'No se puede editar esa tabla.';
    clave = String(clave || '').trim().toUpperCase(); if (!clave) return 'Escribe la clave.';
    let id = clave.replace(/\s+/g, ''); let n = 2;
    while (t.filas.some((f) => f.id === id)) id = clave.replace(/\s+/g, '') + '_' + n++;
    const filas = t.filas.map(({ id: i, clave: c, etiqueta: e, auto, por: p }) => {
      const o = { id: i, clave: c }; if (e) o.etiqueta = e; if (auto) { o.auto = auto; o.por = p; }
      const base = (BASE.find((x) => x.id === tablaId).filas.find((x) => x.id === i) || {});
      if (base.por && !auto) o.por = base.por;
      const prev = ((cfg().filas || {})[tablaId] || []).find((x) => x.id === i); if (prev && prev.por) o.por = prev.por;
      return o;
    });
    const nueva = { id, clave }; if (Number(por) > 0) nueva.por = Number(por); if (etiqueta) nueva.etiqueta = String(etiqueta).trim();
    filas.push(nueva);
    cfg().filas = { ...(cfg().filas || {}), [tablaId]: filas }; guardarCfg();
    return null;
  }
  function quitarFila(tablaId, filaId) {
    const t = tablas().find((x) => x.id === tablaId); if (!t || !t.editable) return;
    const actual = Array.isArray((cfg().filas || {})[tablaId]) ? cfg().filas[tablaId]
      : BASE.find((x) => x.id === tablaId).filas.map((f) => ({ ...f }));
    cfg().filas = { ...(cfg().filas || {}), [tablaId]: actual.filter((f) => f.id !== filaId) }; guardarCfg();
  }
  function moverFila(tablaId, filaId, paso) {
    const actual = Array.isArray((cfg().filas || {})[tablaId]) ? cfg().filas[tablaId].slice()
      : BASE.find((x) => x.id === tablaId).filas.map((f) => ({ ...f }));
    const i = actual.findIndex((f) => f.id === filaId), j = i + paso;
    if (i < 0 || j < 0 || j >= actual.length) return;
    [actual[i], actual[j]] = [actual[j], actual[i]];
    cfg().filas = { ...(cfg().filas || {}), [tablaId]: actual }; guardarCfg();
  }
  function restablecerTabla(tablaId) { const f = { ...(cfg().filas || {}) }; delete f[tablaId]; cfg().filas = f; guardarCfg(); }

  // ---------- guardado ----------
  /* Una sola hoja de trabajo, sin fecha, que vive fuera de los días. Antes era
     puramente local; ahora el dato vive en el estado de la app y viaja como su
     propia parte, así que se captura en un equipo y se lee en el otro. Se sigue
     guardando bajo la misma clave para no perder lo ya escrito. */
  const leer = () => D.estado.sec;
  function grabar(v) {
    if (v && v !== D.estado.sec) D.estado.sec = v;
    return D.guardarSec();
  }
  /* Vaciar, no borrar la clave: el vacío es lo que el otro equipo tiene que ver
     para que la mezcla lo lea como borrado y no como «este equipo no mandó
     nada», que dejaría revivir lo limpiado en la próxima sincronización. */
  const limpiar = () => { D.estado.sec = {}; D.guardarSec(); };

  /** Lee una casilla, siguiendo el espejo si la fila lo tiene. */
  function valor(datos, tablaId, filaId, campo) {
    const t = tablas().find((x) => x.id === tablaId);
    const f = t && t.filas.find((x) => x.id === filaId);
    if (f && f.espejo) return ((datos[f.espejo.tabla] || {})[f.espejo.fila] || {})[campo] ?? '';
    return ((datos[tablaId] || {})[filaId] || {})[campo] ?? '';
  }

  function escribir(datos, tablaId, filaId, campo, v) {
    const t = tablas().find((x) => x.id === tablaId);
    const f = t && t.filas.find((x) => x.id === filaId);
    /* Escribir en una fila espejo escribe en su original: el S16 es uno solo. */
    const dt = f && f.espejo ? f.espejo.tabla : tablaId;
    const df = f && f.espejo ? f.espejo.fila : filaId;
    if (!datos[dt]) datos[dt] = {};
    if (!datos[dt][df]) datos[dt][df] = {};
    const s = String(v).trim();
    if (s === '') delete datos[dt][df][campo];
    else datos[dt][df][campo] = s;
    if (!Object.keys(datos[dt][df]).length) delete datos[dt][df];
    if (!Object.keys(datos[dt]).length) delete datos[dt];
    grabar(datos);
  }

  /** Una tabla resuelta: cada fila con lo escrito y lo calculado. */
  /**
   * El S11T del conteo de la tarde del día anterior, en parrillas. Sale de la
   * lectura cruda de la hoja, que es lo único que lo guarda: escrito a mano en
   * Inventario no queda, porque no tiene casilla propia.
   */
  function lecturaS11T(fecha) {
    const ayer = D.sumarDias(fecha, -1);
    const reg = D.estado.dias[ayer];
    const v = reg && reg.crudo ? num(reg.crudo.S11T) : null;
    return { fecha: ayer, parrillas: v == null || Number.isNaN(v) ? null : v };
  }

  /** Lo que hace falta para el aviso de S11T: lo que quedó y lo que se hizo. */
  function alertaS11T(fecha) {
    const { fecha: ayer, parrillas } = lecturaS11T(fecha);
    const reg = D.estado.dias[ayer];
    const turnos = (reg && D.migrar(reg).turnos.S11) || {};
    const qq = r2(Object.values(turnos).reduce((a, b) => a + (Number(b) || 0), 0));
    const rend = Number((D.fichaPorClave('S11') || {}).rend) || 0;
    return {
      fecha: ayer, hay: parrillas != null, parrillas,
      bolsas: parrillas == null ? null : r2(parrillas * POR_PARRILLA_S11T),
      qq, prodBolsas: Math.round(qq * rend),
      poco: parrillas != null && parrillas <= TOPE_S11T,
      tope: TOPE_S11T,
    };
  }

  function resolver(tabla, datos, fecha) {
    const filas = tabla.filas.map((f) => {
      const v = {};
      tabla.cols.forEach((c) => { if (c.k !== 'clave') v[c.k] = valor(datos, tabla.id, f.id, c.k); });
      /* Una fila con `auto` trae su número de la lectura cuando no se escribió
         nada encima; lo escrito a mano siempre manda. */
      let autoVal = null;
      if (f.auto && f.id === 'S11T' && fecha) {
        autoVal = lecturaS11T(fecha).parrillas;
        if (autoVal != null && String(v[f.auto] ?? '').trim() === '') v[f.auto] = String(autoVal);
      }
      return { ...f, v, autoVal, calc: tabla.calc(f, v) };
    });
    const pies = (tabla.pies || []).map((pie) => {
      const dentro = pie.de === '*' ? filas : filas.filter((f) => pie.de.includes(f.id));
      return { ...pie, valor: r2(dentro.reduce((a, f) => a + (Number(f.calc[pie.k]) || 0), 0)) };
    });
    return { ...tabla, filas, pies };
  }

  window.Secundarios = {
    get TABLAS() { return tablas(); }, BASE, BELCA, orden, mover, agregarFila, quitarFila, moverFila, restablecerTabla, EDITABLES, leer, grabar, limpiar, escribir, valor, resolver,
    alertaS11T, lecturaS11T, POR_PARRILLA_S11T, TOPE_S11T,
    calcBelca, calcCz, num, r2, PERCHA, CZ3_POR_PERCHA,
  };
})();
