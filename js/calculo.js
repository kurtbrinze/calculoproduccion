/* Motor de cálculo.

   Cadena por producto, todo en BOLSAS salvo donde diga QQ:

     stockAyer       = conteo de cierre del día anterior
     prodAyerBolsas  = quintales producidos ayer × rendimiento
     disponible      = stockAyer + prodAyerBolsas
     teóricoPMHoy    = max(0, disponible − venta de hoy)
     demandaHorizonte= suma de la venta de los días que hay que cubrir
     stockSeguridad  = venta promedio diaria × colchón de días
     necesidad       = demandaHorizonte + stockSeguridad − teóricoPMHoy
     topeVidaÚtil    = venta promedio diaria × días de cobertura máxima − teóricoPMHoy
     sugeridoQQ      = max(0, min(necesidad, topeVidaÚtil)) / rendimiento, al múltiplo

   Y con la decisión ya tomada (los quintales repartidos por turno):

     teóricoPMMañana = teóricoPMHoy + producción decidida − venta de mañana
     cobertura       = (teóricoPMHoy + producción decidida) / venta promedio diaria
*/
(function (raiz) {
  'use strict';
  const D = (typeof require === 'function' && typeof module !== 'undefined') ? require('./datos.js') : raiz.Datos;

  const redondea = (n, dec = 2) => Math.round((n + Number.EPSILON) * 10 ** dec) / 10 ** dec;

  /** Sube al siguiente múltiplo. Trabaja en centésimas para evitar 0.1+0.2. */
  function alMultiploArriba(qq, mult) {
    if (!(mult > 0)) return redondea(qq, 2);
    const m = Math.round(mult * 100), v = Math.round(qq * 100);
    return redondea((Math.ceil(v / m) * m) / 100, 2);
  }
  /** Baja al múltiplo anterior: se usa al repartir para no pasarse del tope. */
  function alMultiploAbajo(qq, mult) {
    if (!(mult > 0)) return redondea(qq, 2);
    const m = Math.round(mult * 100), v = Math.round(qq * 100);
    return redondea((Math.floor(v / m) * m) / 100, 2);
  }

  /* La vida útil y el colchón se definen por familia; el producto puede pisarlos. */
  const politica = (params, clave) => {
    const p = params.prod[clave] || {};
    const f = params.familias[p.familia] || {};
    const vu = p.vidaUtil != null ? p.vidaUtil : f.vidaUtil;
    const md = p.minDespacho != null ? p.minDespacho : f.minDespacho;
    const co = p.colchon != null ? p.colchon : f.colchon;
    return {
      vidaUtil: vu, minDespacho: md, colchon: Number(co) || 0,
      cobMax: Math.max(1, (vu || 0) - (md || 0)),
    };
  };
  const vidaUtil = politica;

  /**
   * Si ese día se produce. Con `plantas` se pregunta por unas plantas en
   * concreto: basta que una trabaje. Sin ellas, vale cualquiera.
   */
  const produceEse = (params, iso, plantas) => {
    const lista = plantas && plantas.length ? plantas : D.PLANTAS.map((x) => x.id);
    return lista.some((x) => D.plantaTrabaja(params, x, iso));
  };

  /** Cuántos días seguidos hay que cubrir según el calendario de producción. */
  function tramoCalendario(params, fecha, plantas) {
    if (params.horizonteModo === 'fijo') return Math.max(1, params.horizonteFijo || 1);
    const corte = Math.max(1, params.cortePorProduccion || 1);
    let vistas = 0;
    for (let d = 1; d <= 14; d++) {
      if (produceEse(params, D.sumarDias(fecha, d), plantas)) {
        vistas++;
        if (vistas >= corte) return d;
      }
    }
    return 7;
  }

  /** La matriz que rige para esa familia: la suya si la tiene, si no la general. */
  function matrizDe(params, familia) {
    const c = params.cobertura || {};
    const propia = c.familias && c.familias[familia];
    if (D.matrizValida(propia)) return propia;
    return D.matrizValida(c.general) ? c.general : null;
  }

  /**
   * Qué días de venta entran en el cálculo, como desplazamientos desde la fecha.
   * Con la tabla, un día marcado se busca en su próxima aparición: marcar el
   * mismo día del cálculo da desplazamiento 0, o sea la venta de hoy.
   */
  function offsetsACubrir(params, fecha, familia, plantas) {
    if (params.horizonteModo === 'tabla') {
      const m = matrizDe(params, familia);
      if (m) {
        const hoy = D.indiceDia(fecha);
        const offs = [];
        for (let d = 0; d < 7; d++) if (m[hoy][d]) offs.push((d - hoy + 7) % 7);
        if (offs.length) return offs.sort((a, b) => a - b);
      }
    }
    const n = tramoCalendario(params, fecha, plantas);
    return Array.from({ length: n }, (_, i) => i + 1);
  }

  /** Compatibilidad: cuántos días cubre el cálculo. */
  function diasACubrir(params, fecha, familia, plantas) {
    return offsetsACubrir(params, fecha, familia, plantas).length;
  }

  /** Construye la matriz por defecto a partir del calendario, para arrancar igual. */
  function matrizDesdeCalendario(params, plantas) {
    const m = D.matrizVacia();
    const base = '2026-10-12';   // un lunes cualquiera: sólo importa el día de la semana
    for (let w = 0; w < 7; w++) {
      const f = D.sumarDias(base, w);
      const n = tramoCalendario(params, f, plantas);
      for (let i = 1; i <= n; i++) m[w][(w + i) % 7] = true;
    }
    return m;
  }

  /**
   * De dónde salen el stock y la producción de ayer para una fecha.
   *
   * La producción es SIEMPRE la del día anterior del calendario, sin buscar y
   * sin sumar tramos: el lunes toma el domingo, el martes el lunes, y así hasta
   * el domingo, que toma el sábado. Es un corrimiento de un día, siempre el
   * mismo. Buscar el último día con producción guardada, o acumular desde el
   * último conteo, mete producción de días que ya estaban contados y distorsiona
   * el teórico de toda la semana.
   *
   * El stock sí se busca: es el último conteo de cierre guardado. Las dos fechas
   * pueden no coincidir y está bien —el conteo del domingo se captura el lunes
   * por la mañana, así que el lunes el stock sale del sábado y la producción del
   * domingo—. Cada columna dice en el encabezado de qué día sale su dato.
   */
  function contexto(estado, fecha) {
    const fStock = D.diaPrevio(fecha, 'inv');
    const fProd = D.sumarDias(fecha, -1);
    return {
      fStock, fProd,
      prevInv: fStock ? (D.migrar(estado.dias[fStock]).invPM || {}) : {},
      prevProd: D.produccionDe(fProd),
    };
  }

  const ventaDe = (estado, params, clave, iso) => {
    const fila = estado.prom[clave] || [];
    const base = Number(fila[D.indiceDia(iso)]) || 0;
    const cal = params.calendario[D.indiceDia(iso)] || {};
    return base * factorTemporadaDe(params, iso) * (Number(cal.factor) || 1) * factorEsp(clave, iso);
  };
  /* Factor de temporada automático de diciembre: venta real de cada día de diciembre 2024 y 2025 entre el
     promedio del mismo día de la semana de las 4 semanas anteriores (bodega + despacho, todas las claves).
     Con «Automático en diciembre» activo (por defecto) reemplaza al factor manual del 1 al 31 de diciembre. */
  const FACTOR_DIC = [[1, 7, 1.10], [8, 14, 1.15], [15, 21, 1.20], [22, 23, 0.80], [24, 24, 0.45], [26, 28, 0.80], [29, 30, 0.65], [31, 31, 0.25]];
  function factorDiciembre(iso) {
    if (!iso || iso.slice(5, 7) !== '12') return null;
    const d = +iso.slice(8, 10), t = FACTOR_DIC.find(([a, b]) => d >= a && d <= b);
    return t ? t[2] : null;
  }
  function factorTemporadaDe(params, iso) {
    if (params.factorDicAuto !== false) { const f = factorDiciembre(iso); if (f != null) return f; }
    return Number(params.factorTemporada) || 1;
  }
  /* Fechas especiales (Centro de Control › Tendencias): cuánto se mueve la venta de la clave ese día
     según el historial (Día de la Madre, Ceniza, Cuaresma…). 1 si no hay fecha o está apagada. */
  const factorEsp = (clave, iso) => { try { return raiz.RZEventos ? (Number(raiz.RZEventos.factorClave(clave, iso)) || 1) : 1; } catch (_) { return 1; } };

  // ---------- pedidos especiales ----------
  /** Días que ese producto necesita entre producción y entrega. */
  function anticipacionDe(params, clave) {
    const p = params.prod[clave] || {};
    const f = params.familias[p.familia] || {};
    const propia = f.anticipacion;
    const base = (params.pedidos || {}).anticipacion;
    return Math.max(0, Number(propia != null ? propia : base) || 0);
  }

  /** Los pedidos vivos de una clave con entrega en esa fecha. */
  function pedidosDe(estado, clave, iso, hoy) {
    return D.pedidosQueCuentan(hoy).filter((p) => p.clave === clave && p.fecha === iso);
  }
  /**
   * Lo pedido, en bolsas de la CLAVE, que es como se calcula la producción.
   *
   * El pedido se guarda en el empaque del cliente: cien bolsas de granel y cien
   * de doce unidades son el mismo número y pesan doce veces distinto. Cada
   * presentación trae su equivalencia contra la bolsa de la clave madre; las
   * que todavía no la tienen puesta valen 1, que es como se contaban antes.
   */
  /* Un pedido de Pedidos trae su equivalencia (bolsas de la clave por bolsa
     pedida, ej. 12DCN → 6CG2N = 2): esa manda, porque la presentación puede no
     existir en el catálogo de Producción. Sin ella, la de Producción. */
  const bolsasDe = (lista) => lista.reduce(
    (a, p) => a + (Number(p.bolsas) || 0) * (Number(p.eq) > 0 ? Number(p.eq) : (p.codigo ? D.equivalenciaDe(p.codigo) : 1)), 0);

  /**
   * Lo que de verdad sale de bodega ese día: la venta promedio más lo que haya
   * comprometido en pedidos. Las bolsas del pedido son una cantidad firme, así
   * que no se multiplican por el factor de temporada.
   */
  const demandaDe = (estado, params, clave, iso, hoy) =>
    ventaDe(estado, params, clave, iso) + bolsasDe(pedidosDe(estado, clave, iso, hoy));

  /** El próximo día que esa planta produce después de la fecha. */
  function proximaCorrida(params, fecha, plantas) {
    for (let d = 1; d <= 14; d++) {
      const f = D.sumarDias(fecha, d);
      if (produceEse(params, f, plantas)) return f;
    }
    return D.sumarDias(fecha, 14);
  }

  /**
   * Pedidos que todavía no caen en el horizonte pero que hay que adelantar:
   * la próxima corrida ya no alcanzaría a producirlos a tiempo.
   */
  function pedidosUrgentes(estado, params, clave, fecha, plantas, offs, hoy) {
    const cubiertos = new Set([fecha, ...offs.map((o) => D.sumarDias(fecha, o))]);
    const corrida = proximaCorrida(params, fecha, plantas);
    const ant = anticipacionDe(params, clave);
    return D.pedidosQueCuentan(hoy).filter((p) => {
      if (p.clave !== clave || cubiertos.has(p.fecha)) return false;
      return D.sumarDias(p.fecha, -ant) < corrida;   // la próxima ya sería tarde
    });
  }

  /** Una fila de la pantalla de decisión. */
  function calcularFila(estado, reg, clave, fecha, ctx) {
    const params = estado.params;
    const cfg = params.prod[clave] || {};
    const rend = Number(cfg.rend) || 0;
    const c = ctx || contexto(estado, fecha);

    const stockManual = D.num(reg.stockAyer[clave]);
    const stockAuto = Number(c.prevInv[clave]);
    const stockAyer = stockManual != null && !Number.isNaN(stockManual)
      ? stockManual : (isFinite(stockAuto) ? stockAuto : 0);
    const stockEsAuto = !(stockManual != null && !Number.isNaN(stockManual));

    const prodManual = D.num(reg.prodAyer[clave]);
    const prodAuto = Number(c.prevProd[clave]);
    const prodAyerQQ = prodManual != null && !Number.isNaN(prodManual)
      ? prodManual : (isFinite(prodAuto) ? prodAuto : 0);
    const prodEsAuto = !(prodManual != null && !Number.isNaN(prodManual));

    /* El producto que se hace de mañana ya viene dentro del conteo de cierre:
       sumarlo otra vez lo contaría dos veces. */
    const yaContado = !!cfg.prodEnConteo;
    const prodAyerBruto = prodAyerQQ * rend;
    const prodAyerB = yaContado ? 0 : prodAyerBruto;

    const inv = stockAyer, prodHoyQQ = prodAyerQQ, prodHoyB = prodAyerB;
    const disponible = stockAyer + prodAyerB;
    const hoyReal = D.hoyISO();
    const pedHoy = pedidosDe(estado, clave, fecha, hoyReal);
    /* Producción nivelada: para claves que un solo cliente compra en bloques
       (el 10PM3 de BELCA). El promedio ya trae su compra normal, así que un
       pedido de ese día no se suma encima: reemplaza al promedio cuando es
       mayor, que es justo el caso de una promoción. */
    const nivelado = !!cfg.nivelado;
    const demNiv = (iso) => Math.max(ventaDe(estado, params, clave, iso),
      bolsasDe(pedidosDe(estado, clave, iso, hoyReal)));
    const ventaHoy = nivelado ? demNiv(fecha)
      : ventaDe(estado, params, clave, fecha) + bolsasDe(pedHoy);
    const teoricoHoy = Math.max(0, disponible - ventaHoy);

    const plantas = plantasDe(params, clave);
    let offs = offsetsACubrir(params, fecha, cfg.familia, plantas);
    if (nivelado) offs = [1, 2, 3, 4, 5, 6, 7];
    const nDias = offs.length;
    const ventas = offs.map((d) => (nivelado ? demNiv(D.sumarDias(fecha, d))
      : demandaDe(estado, params, clave, D.sumarDias(fecha, d), hoyReal)));
    const demandaVenta = offs.reduce((a, d) => a + ventaDe(estado, params, clave, D.sumarDias(fecha, d)), 0);
    const fT = D.sumarDias(fecha, offs[0] || 1), factorTemp = factorTemporadaDe(params, fT), factorTempAuto = params.factorDicAuto !== false && factorDiciembre(fT) != null;
    const fechasEsp = [0, ...offs].map((d) => { const iso = D.sumarDias(fecha, d); return { fecha: iso, factor: factorEsp(clave, iso) }; }).filter((x) => Math.abs(x.factor - 1) >= 0.005);

    /* Los pedidos del horizonte ya van dentro de `ventas`; los de más allá se
       suman aparte cuando la próxima corrida llegaría tarde. */
    const pedHorizonte = offs.flatMap((d) => pedidosDe(estado, clave, D.sumarDias(fecha, d), hoyReal));
    const pedUrgentes = nivelado ? [] : pedidosUrgentes(estado, params, clave, fecha, plantas, offs, hoyReal);
    const pedidos = [...pedHorizonte, ...pedUrgentes];
    const pedidoBolsas = bolsasDe(pedidos);
    const demanda = ventas.reduce((a, b) => a + b, 0) + bolsasDe(pedUrgentes);
    const conVenta = ventas.filter((v) => v > 0).length;
    /* El promedio diario rige el colchón y la vida útil, así que sale sólo de
       la venta corriente: un pedido grande no debe inflar el stock de seguridad. */
    /* Nivelada: el promedio es el de la semana entera, días sin compra incluidos. */
    const promDia = nivelado ? demandaVenta / 7 : (conVenta ? demandaVenta / conVenta : 0);

    const { vidaUtil: vu, minDespacho, cobMax, colchon } = politica(params, clave);
    const seguridad = Math.ceil(promDia * colchon);
    let necesidad = demanda + seguridad - teoricoHoy;
    /* El tope de vida útil cuida de no producir de más contra la venta
       promedio; un pedido es demanda firme y no se deja recortar por él. */
    let topeVida = promDia * cobMax + pedidoBolsas - teoricoHoy;
    /* Nivelada: la menor producción pareja, igual en cada día que se produce
       desde hoy, con la que el inventario no baja del colchón en ningún día de
       la semana que viene. Lo de hoy está para mañana. Se recalcula cada día,
       así que un sobrante o un faltante se corrige solo en las corridas que
       siguen. El tope de vida útil no la recorta: es pareja por construcción. */
    let nivelDia = null;
    if (nivelado) {
      let n = 0, acum = 0, x = 0;
      for (let k = 1; k <= 7; k++) {
        const fp = D.sumarDias(fecha, k - 1);
        if (k === 1 || produceEse(params, fp, plantas)) n++;
        acum += ventas[k - 1];
        if (n > 0) x = Math.max(x, (seguridad + acum - teoricoHoy) / n);
      }
      nivelDia = Math.ceil(Math.max(0, x));
      necesidad = nivelDia;
      topeVida = Infinity;
    }
    const sugeridoB = Math.max(0, Math.min(necesidad, topeVida));
    const sugeridoQQcrudo = rend > 0 ? sugeridoB / rend : 0;
    const mult = Number(cfg.mult) || 0;
    let sugeridoQQ = alMultiploArriba(sugeridoQQcrudo, mult);
    if (mult > 0 && sugeridoQQcrudo < mult / 2) sugeridoQQ = 0;   // menos de medio lote no se arranca

    /* Temporada (app Temporadas del Centro): lo programado para el pedido especial se suma encima de la
       producción normal, si en la tarjeta de temporada está marcado que entre al cálculo. Ese producto
       se aparta para el pedido, así que no cuenta para el teórico ni la cobertura de la venta normal. */
    const tempQQ = raiz.RZTemp ? redondea(raiz.RZTemp.extraQQ(fecha, clave), 2) : 0;
    const sugeridoNormalQQ = sugeridoQQ;
    if (tempQQ > 0) sugeridoQQ = redondea(sugeridoQQ + tempQQ, 2);

    // decisión ya capturada
    const asign = reg.turnos[clave] || {};
    const decididoQQ = redondea(Object.values(asign).reduce((a, b) => a + (Number(b) || 0), 0), 2);
    const decididoB = Math.max(0, decididoQQ - tempQQ) * rend;
    const ventaManana = nivelado ? demNiv(D.sumarDias(fecha, 1))
      : demandaDe(estado, params, clave, D.sumarDias(fecha, 1), hoyReal);
    const teoricoManana = teoricoHoy + decididoB - ventaManana;
    const cobertura = promDia > 0 ? (teoricoHoy + decididoB) / promDia : null;

    /* Si hace falta producto pero un solo lote se pasaría de largo, no es un
       faltante que la app deba resolver: se avisa aparte para decidirlo a mano. */
    const bajoLote = sugeridoNormalQQ === 0 && necesidad > 0 && mult > 0 && sugeridoQQcrudo < mult / 2;

    /* Lo que de verdad va a quedar para el pedido, con lo decidido o, si
       todavía no se reparte, con lo sugerido. */
    const cubreB = teoricoHoy + (decididoQQ > 0 ? decididoB : sugeridoNormalQQ * rend);
    /* En nivelada los pedidos se cubren repartidos en varias corridas: lo de
       hoy solo no tiene por qué alcanzarlos. */
    const faltaPedido = !nivelado && pedidoBolsas > 0 ? Math.max(0, pedidoBolsas - cubreB) : 0;

    let alerta = 'OK';
    if (faltaPedido > 0) alerta = 'PEDIDO EN RIESGO';
    else if (demanda <= 0 && teoricoHoy <= 0) alerta = 'SIN VENTA';
    else if (bajoLote) alerta = 'MENOS DE UN LOTE';
    else if (teoricoManana < 0) alerta = 'FALTANTE';
    else if (cobertura != null && cobertura > cobMax) alerta = 'EXCESO';
    else if (necesidad > topeVida && topeVida > 0) alerta = 'TOPE VIDA UTIL';

    const invPM = D.num(reg.invPM[clave]);
    const invPMv = invPM != null && !Number.isNaN(invPM) ? invPM : null;
    /* Positivo = quedó menos producto del que decía la teoría, o sea se vendió
       más que el promedio de ese día. */
    const difVenta = invPMv == null ? null : teoricoHoy - invPMv;

    return {
      clave, familia: cfg.familia, rend, mult,
      plantas,
      stockAyer, stockEsAuto, fechaStock: c.fStock,
      prodAyerQQ, prodAyerB, prodAyerBruto, prodEsAuto, fechaProd: c.fProd, yaContado,
      invPM: invPMv, difVenta,
      inv, prodHoyQQ, prodHoyB, disponible,
      ventaHoy, teoricoHoy,
      nDias, offs, ventas, demanda, demandaVenta, promDia, seguridad,
      pedidos, pedidoBolsas, pedidoHoy: bolsasDe(pedHoy), pedHoy,
      pedUrgentes, faltaPedido, anticipacion: anticipacionDe(params, clave),
      necesidad, topeVida, cobMax, vidaUtil: vu, minDespacho, colchon,
      objetivoDias: nDias + colchon, nivelado, nivelDia,
      sugeridoB, sugeridoQQcrudo, sugeridoQQ, tempQQ, sugeridoNormalQQ, fechasEsp, factorTemp, factorTempAuto,
      asign, decididoQQ, decididoB, bajoLote,
      ventaManana, teoricoManana, cobertura, alerta,
    };
  }

  function calcularTodo(estado, reg, fecha) {
    const ctx = contexto(estado, fecha);
    const filas = D.activos().map((p) => calcularFila(estado, reg, p.clave, fecha, ctx));
    return { filas, turnos: resumenTurnos(estado, filas, fecha),
      plantas: resumenPlantas(estado, filas, fecha), ctx };
  }

  /** Las plantas donde esa clave se puede producir. */
  function plantasDe(params, clave) {
    const c = params.prod[clave] || {};
    const m = c.plantas || {};
    const out = D.PLANTAS.map((p) => p.id).filter((id) => m[id]);
    return out.length ? out : ['Z18'];
  }

  /**
   * Los turnos que esa clave puede usar de verdad: los suyos, activos y de una
   * planta donde se produce. Si la combinación no deja ninguno, se devuelven
   * todos los suyos y se marca el desajuste para avisarlo en Parámetros.
   */
  function turnosUtiles(params, clave) {
    const c = params.prod[clave] || {};
    const activos = (c.turnos || []).filter((t) => (params.turnos[t] || {}).activo !== false);
    const pl = plantasDe(params, clave);
    const enPlanta = activos.filter((t) => pl.includes(D.plantaDeTurno(t)));
    return enPlanta.length ? { turnos: enPlanta, desajuste: false }
                           : { turnos: activos, desajuste: activos.length > 0 };
  }

  /** Sugerido y decidido partidos por planta de producción. */
  function resumenPlantas(estado, filas, fecha) {
    const out = {};
    D.PLANTAS.forEach((p) => {
      const trabaja = !fecha || produceEse(estado.params, fecha, [p.id]);
      out[p.id] = { id: p.id, nombre: p.nombre, trabaja, sugerido: 0, decidido: 0, tope: 0, claves: [] };
      D.turnosDePlanta(p.id).forEach((t) => {
        const c = estado.params.turnos[t.id] || {};
        if (c.activo !== false && trabaja) out[p.id].tope = redondea(out[p.id].tope + (Number(c.tope) || 0), 2);
      });
    });
    out.AMBAS = { id: 'AMBAS', nombre: 'Más de una planta', sugerido: 0, decidido: 0, tope: 0, claves: [] };
    filas.forEach((f) => {
      const destino = f.plantas.length > 1 ? 'AMBAS' : f.plantas[0];
      if (out[destino] && f.sugeridoQQ) {
        out[destino].sugerido = redondea(out[destino].sugerido + f.sugeridoQQ, 2);
        out[destino].claves.push(f.clave);
      }
      Object.entries(f.asign).forEach(([t, v]) => {
        const n = Number(v) || 0;
        if (!n) return;
        const pl = D.plantaDeTurno(t);
        if (out[pl]) out[pl].decidido = redondea(out[pl].decidido + n, 2);
      });
    });
    return out;
  }

  /**
   * Si ese turno trabaja esa fecha. Normalmente basta con el calendario de su
   * planta; en un feriado se mira además el momento, porque es ahí donde la
   * mañana y la tarde se separan —se descansa la tarde anterior y se produce
   * la mañana del feriado.
   */
  function turnoTrabaja(params, turnoId, fecha) {
    if (!fecha) return true;
    return D.plantaTrabaja(params, D.plantaDeTurno(turnoId), fecha,
      D.momentoDeTurno(turnoId, fecha));
  }

  /** Cuánto lleva cada turno contra su tope. */
  function resumenTurnos(estado, filas, fecha) {
    const out = {};
    D.TURNOS.forEach((t) => {
      const cfg = estado.params.turnos[t.id] || {};
      const trabaja = turnoTrabaja(estado.params, t.id, fecha);
      out[t.id] = {
        id: t.id, nombre: t.nombre, papel: t.papel,
        momento: D.momentoDeTurno(t.id, fecha), rota: !!t.rota,
        planta: D.plantaDeTurno(t.id), trabaja,
        tope: Number(cfg.tope) || 0, minimo: Number(cfg.minimo) || 0,
        activo: cfg.activo !== false && trabaja,
        usado: 0, sugerido: 0, claves: [],
      };
    });
    filas.forEach((f) => {
      Object.entries(f.asign).forEach(([t, v]) => {
        const n = Number(v) || 0;
        if (out[t] && n) { out[t].usado = redondea(out[t].usado + n, 2); out[t].claves.push(f.clave); }
      });
    });
    Object.values(out).forEach((t) => {
      t.libre = redondea(t.tope - t.usado, 2);
      t.pct = t.tope > 0 ? t.usado / t.tope : 0;
      t.excedido = t.usado > t.tope + 1e-9;
      t.bajoMinimo = t.activo && t.minimo > 0 && t.usado < t.minimo - 1e-9;
    });
    return out;
  }

  /** Lo que cada turno tiene libre ahora mismo. */
  function cupos(estado, filas, soloClaves, fecha) {
    const res = resumenTurnos(estado, filas, fecha);
    const libre = {};
    Object.values(res).forEach((t) => {
      let usado = t.usado;
      if (soloClaves) {   // al re-repartir, lo de esas claves vuelve al cupo
        filas.filter((f) => soloClaves.includes(f.clave)).forEach((f) => {
          usado -= Number(f.asign[t.id]) || 0;
        });
      }
      libre[t.id] = t.activo ? redondea(t.tope - usado, 2) : 0;
    });
    return libre;
  }

  /**
   * Reparte el sugerido entre los turnos que pueden hacer cada clave.
   *
   * Recorre los turnos en orden. En cada uno toma las claves cuyo primer turno
   * con cupo es ése, y si lo que piden no cabe, lo reparte en proporción a lo
   * que pide cada una, en múltiplos enteros. Así ninguna clave se queda en cero
   * sólo porque otra llegó antes. Lo que no cabe en ningún turno se reporta.
   */
  function repartir(estado, reg, fecha, claves) {
    const base = calcularTodo(estado, reg, fecha).filas;
    const objetivo = claves && claves.length ? claves : base.map((f) => f.clave);
    const libre = cupos(estado, base, objetivo, fecha);

    const falta = {}, mult = {}, pref = {}, dado = {};
    /* Tope de la clave en cada turno (Parámetros → Productos). Lo que le queda
       a esa clave en ese turno; sin tope, todo el cupo del turno. Así una clave
       grande no se come la capacidad que el turno necesita para los otros panes:
       al llegar a su tope, lo que falta pasa al siguiente turno. */
    const cab = (c, t) => {
      const tt = Number(((estado.params.prod[c] || {}).topeTurno || {})[t]) || 0;
      return tt > 0 ? Math.max(0, redondea(tt - ((dado[c] || {})[t] || 0), 2)) : Infinity;
    };
    /* Las claves cuyos turnos no trabajan ese día no entran al reparto: no es
       que no quepan, es que esa planta descansa. Se reportan aparte. */
    const sinTurnoHoy = [];
    base.filter((f) => objetivo.includes(f.clave)).forEach((f) => {
      const cfg = estado.params.prod[f.clave];
      const suyos = turnosUtiles(estado.params, f.clave).turnos;
      /* Un turno puede estar activo —se ve en Producción y se le puede escribir
         a mano— y aun así quedar fuera del reparto automático. El sugerido no
         cambia por eso: lo que cambia es dónde la app propone ponerlo. */
      const hoy = suyos.filter((t) => turnoTrabaja(estado.params, t, fecha)
        && (estado.params.turnos[t] || {}).reparte !== false);
      if (!hoy.length) {
        dado[f.clave] = {};
        if (f.sugeridoQQ > 0) sinTurnoHoy.push({ clave: f.clave, qq: f.sugeridoQQ });
        return;
      }
      /* El tope del día del producto manda sobre el sugerido: por muchos
         quintales que haga falta, no hay más moldes ni más vueltas. */
      const tope = Number(cfg.maxDia) > 0 ? Number(cfg.maxDia) : Infinity;
      falta[f.clave] = Math.min(f.sugeridoQQ, tope);
      mult[f.clave] = Number(cfg.mult) || 0;
      pref[f.clave] = hoy;
      dado[f.clave] = {};
    });

    /* Productos que se reparten por porcentaje, antes que la cascada: su regla
       es propia y el reparto general les pasaría por encima. Cada turno recibe
       su parte redondeada hacia arriba al múltiplo, sin pasar del cupo que le
       queda; lo que no entre en uno se le ofrece al otro. */
    Object.keys(falta).forEach((c) => {
      const cfg = estado.params.prod[c] || {};
      if (cfg.reparto !== 'porcentaje') return;
      const hoy = pref[c];
      const pesos = cfg.pesos || {};
      const suma = hoy.reduce((a, t) => a + (Number(pesos[t]) || 0), 0);
      if (!suma || falta[c] <= 1e-9) return;
      const m = mult[c] || 0;
      const total = falta[c];
      let dadoYa = 0;
      hoy.forEach((t, i) => {
        const queda = redondea(total - dadoYa, 2);
        if (queda <= 1e-9) return;
        /* Al último turno le toca lo que quede, para no perder nada por el
           redondeo de los de antes. */
        const ideal = i === hoy.length - 1 ? queda
          : Math.min(queda, m > 0 ? alMultiploArriba(total * ((Number(pesos[t]) || 0) / suma), m)
                                  : total * ((Number(pesos[t]) || 0) / suma));
        const dar = redondea(Math.min(ideal, libre[t] || 0, cab(c, t)), 2);
        if (dar <= 1e-9) return;
        dado[c][t] = redondea((dado[c][t] || 0) + dar, 2);
        libre[t] = redondea(libre[t] - dar, 2);
        dadoYa = redondea(dadoYa + dar, 2);
      });
      falta[c] = redondea(total - dadoYa, 2);
    });

    const conCupo = (c) => pref[c].find((t) => (libre[t] || 0) > 1e-9 && cab(c, t) > 1e-9);

    for (let vuelta = 0; vuelta < 6; vuelta++) {
      let avance = false;
      for (const turno of D.TURNOS.map((t) => t.id)) {
        const cupo = libre[turno] || 0;
        if (cupo <= 1e-9) continue;
        const cand = Object.keys(falta).filter((c) => falta[c] > 1e-9 && conCupo(c) === turno);
        if (!cand.length) continue;

        /* Lo que cada clave puede pedirle a este turno, ya con su tope. */
        const pc = {};
        cand.forEach((c) => { pc[c] = Math.min(falta[c], cab(c, turno)); });
        const pide = cand.reduce((a, c) => a + pc[c], 0);
        if (pide <= cupo + 1e-9) {
          // cabe todo: cada clave recibe lo que le falta
          cand.forEach((c) => {
            const dar = alMultiploAbajo(Math.min(pc[c], libre[turno]), mult[c]) ||
                        (libre[turno] + 1e-9 >= mult[c] && pc[c] + 1e-9 >= mult[c] ? mult[c] : 0);
            if (dar <= 0) return;
            dado[c][turno] = redondea((dado[c][turno] || 0) + dar, 2);
            libre[turno] = redondea(libre[turno] - dar, 2);
            falta[c] = redondea(falta[c] - dar, 2);
            avance = true;
          });
        } else {
          // no cabe: reparto proporcional, redondeando hacia abajo al múltiplo
          const parte = {};
          cand.forEach((c) => {
            const bruto = cupo * (pc[c] / pide);
            parte[c] = { bruto, dar: alMultiploAbajo(Math.min(bruto, pc[c]), mult[c]) };
          });
          cand.forEach((c) => {
            const dar = parte[c].dar;
            if (dar <= 0) return;
            dado[c][turno] = redondea((dado[c][turno] || 0) + dar, 2);
            libre[turno] = redondea(libre[turno] - dar, 2);
            falta[c] = redondea(falta[c] - dar, 2);
            avance = true;
          });
          // el sobrante se da de a un múltiplo al que quedó más corto
          let guarda = 0;
          while (libre[turno] > 1e-9 && guarda++ < 200) {
            const elegible = cand
              .filter((c) => falta[c] > 1e-9 && mult[c] > 0 && libre[turno] + 1e-9 >= mult[c]
                && cab(c, turno) + 1e-9 >= mult[c])
              .sort((a, b) => (parte[b].bruto - (dado[b][turno] || 0)) - (parte[a].bruto - (dado[a][turno] || 0)));
            if (!elegible.length) break;
            const c = elegible[0], dar = Math.min(mult[c], falta[c], cab(c, turno));
            dado[c][turno] = redondea((dado[c][turno] || 0) + dar, 2);
            libre[turno] = redondea(libre[turno] - dar, 2);
            falta[c] = redondea(falta[c] - dar, 2);
            avance = true;
          }
        }
      }
      if (!avance) break;
    }

    /* Turnos con mínimo: si quedaron por debajo, se completan con las claves
       que ese turno sabe hacer, empezando por la de menor cobertura. */
    D.TURNOS.forEach((t) => {
      const cfg = estado.params.turnos[t.id] || {};
      const minimo = Number(cfg.minimo) || 0;
      if (cfg.activo === false || minimo <= 0) return;
      if (!turnoTrabaja(estado.params, t.id, fecha)) return;
      let usado = redondea((cfg.tope || 0) - (libre[t.id] || 0), 2);
      if (usado >= minimo - 1e-9) return;
      const aptas = base
        .filter((f) => objetivo.includes(f.clave) && pref[f.clave] && pref[f.clave].includes(t.id))
        .sort((a, b) => {
          const ca = a.promDia > 0 ? a.teoricoHoy / a.promDia : 1e9;
          const cb = b.promDia > 0 ? b.teoricoHoy / b.promDia : 1e9;
          return ca - cb;
        });
      let guarda = 0;
      while (usado < minimo - 1e-9 && guarda++ < 200) {
        const f = aptas.find((x) => (mult[x.clave] || 0) > 0 && usado + mult[x.clave] <= (cfg.tope || 0) + 1e-9
          && cab(x.clave, t.id) + 1e-9 >= mult[x.clave]);
        if (!f) break;
        const m = mult[f.clave];
        dado[f.clave][t.id] = redondea((dado[f.clave][t.id] || 0) + m, 2);
        libre[t.id] = redondea((libre[t.id] || 0) - m, 2);
        usado = redondea(usado + m, 2);
      }
    });

    Object.keys(dado).forEach((c) => { reg.turnos[c] = dado[c]; });
    const sinCupo = Object.keys(falta)
      .filter((c) => falta[c] > 1e-9)
      .map((c) => ({ clave: c, qq: redondea(falta[c], 2) }));
    return { sinCupo, sinTurnoHoy };
  }

  function limpiarReparto(reg, claves) {
    (claves && claves.length ? claves : Object.keys(reg.turnos)).forEach((c) => { reg.turnos[c] = {}; });
  }

  const api = {
    factorTemporadaDe, factorDiciembre, FACTOR_DIC,
    redondea, alMultiploArriba, alMultiploAbajo, politica, vidaUtil, produceEse,
    diasACubrir, offsetsACubrir, tramoCalendario, matrizDesdeCalendario, matrizDe,
    ventaDe, demandaDe, pedidosDe, pedidosUrgentes, anticipacionDe, proximaCorrida, bolsasDe,
    contexto, calcularFila, calcularTodo, resumenTurnos, resumenPlantas,
    plantasDe, turnosUtiles, turnoTrabaja, repartir, limpiarReparto, cupos,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Calculo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
