/* Promedios desde los crudos semanales.
 *
 * La app Pedidos lee los sábados los crudos de despacho y bodega (últimas 4
 * semanas) y sube a su nube el despacho por código y día de la semana, con
 * las mismas reglas de PROM_VD: el día lo manda «Verificado Fecha», entran
 * cambios y reposiciones, y se divide la suma entre los días de ese día de la
 * semana en que hubo despacho (AM / AJ = AL).
 *
 * Aquí se juntan los códigos en su clave madre —la que se parametriza en
 * Pedidos; si no hay, la clave de la presentación o el código del producto—,
 * se comparan con los promedios actuales y se aplican con un botón.
 * Usa la misma clave de nube que «Pedidos en su propia app».
 */
(function (raiz) {
  'use strict';
  const D = raiz.Datos;
  const leerJ = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const grabarJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const CACHE = 'panprod_promCrudos';
  const estado = { cargando: false, error: '' };

  const mejor = (a, b) => (!a ? b : !b ? a : (b._u || 0) > (a._u || 0) ? b : a);
  /* Lo último de la nube de Pedidos (y de este equipo, si se abre en el centro). */
  async function traer() {
    const PE = raiz.PedidosExt;
    const local = ((leerJ('pedpana.col', null) || {}).catalogo) || {};
    let prom = mejor(mejor((leerJ(CACHE, {}) || {}).prom, local.promedios), (leerJ('rz.promCrudos', {}) || {}).promedios), madres = mejor((leerJ(CACHE, {}) || {}).madres, local.madres);
    estado.error = '';
    if (PE && PE.clave()) {
      estado.cargando = true;
      try {
        const r = await fetch(PE.url(), { headers: { 'X-Pedidos-Key': PE.clave() }, cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
        const cat = (j.data && j.data.col && j.data.col.catalogo) || {};
        prom = mejor(prom, cat.promedios); madres = mejor(madres, cat.madres);
      } catch (e) { estado.error = String(e.message || e); }
      estado.cargando = false;
    } else if (!prom) estado.error = 'sin-clave';
    grabarJ(CACHE, { ...guardado(), prom, madres });
    return { prom, madres };
  }
  const guardado = () => leerJ(CACHE, {}) || {};

  /* Tabla Codigo_Prod del libro Calculo_Produccion (pestaña RENDIMIENTO): CLAVE → CODIGO 2.
     Es la que agrupa las presentaciones (R, O, C…) en su producto en PROM_VD. CODIGO 2 es el
     «codigo» del producto en Producción (10HR3 = 1, CZ3 = 134…). */
  const CODIGO_PROD = {"10HR3":1,"10HD6":2,"5HD2":1,"5HE8":4,"10HD7":5,"5HD8":6,"5HG7":7,"5HM4":9,"4HM4":9,"5HC1":13,"6PC4":14,"10HM5":15,"12WY1":17,"12WYK":18,"12WYK+P":18,"S26":25,"S19":26,"S11":28,"S11T":28,"10S11T":28,"S25":30,"S32":31,"10PM3":32,"10FP8":33,"8PL1":34,"15PL1":34,"PL1U":34,"PL1T":34,"12PB2":40,"6HD12":41,"RO3":45,"RO5":46,"5ST2":49,"6MU1":50,"16PA1":51,"PS1":54,"PS3C":55,"PS3J1/2":56,"PS3M":57,"PS3M1/2":58,"PSC":59,"10CH2":66,"5CHD":69,"10CHD":69,"20EN4":74,"ME4":443,"MG1":77,"MG4":79,"TO2":81,"CZ5":134,"20CZ4":87,"10CZ4":573,"12CG2":88,"12ES2":90,"24ES1":91,"BOLSA1":92,"BOLSA10":93,"BOLSA20":94,"BOLSA25":95,"BOLSA30":96,"BOLSA5":97,"BOLSA50":98,"BOLSA75":99,"CAJA1":100,"CAJA2.5":102,"CAJA3":103,"CAJA3.5":104,"CAJA4":105,"CAJA5":106,"CAJA50":107,"DMO":108,"BTS":109,"CBT":110,"COSTAL":111,"DPO":112,"GAF":113,"TL":115,"PS4":116,"20PS4":116,"RY1":119,"100RY1":119,"EN1":122,"30EN1":122,"SE2":125,"100SE2":125,"MA3":128,"100MA3":128,"20MA1":377,"CZ3":134,"200CZ3":134,"CZ3O":134,"CZ3R":134,"PS3":384,"20PS3":384,"250PS3":384,"10HR3R":1,"10HD6R":237,"5HD2R":238,"5HE8R":239,"10HD7R":5,"5HD8R":241,"5HG7R":242,"5HM4R":9,"5HC1R":244,"12PC4R":14,"12WY1R":17,"12WYKR":18,"S26R":25,"S19R":26,"S11R":28,"S11TR":28,"S25R":253,"10PM3R":32,"10FP8R":33,"15PL1R":34,"12PB2R":257,"RO3R":259,"6MU1R":264,"16PA1R":265,"20MR1R":267,"10CH2R":270,"CHDR":69,"10CHDR":69,"20EN4R":74,"ME4R":278,"MG1R":77,"MG4R":79,"TO2R":281,"20CZ4R":87,"12ES2R":283,"24ES1R":284,"PS4R":285,"RY1R":119,"EN1R":122,"SE2R":125,"MA3R":128,"20MA1R":292,"PS3R":410,"S26O":25,"S19O":26,"20CZ4O":87,"PS3O":349,"TNL":352,"DMO2":353,"6CHO":355,"CBT2":356,"BTS2":357,"MG1O":77,"MG4O":79,"5HE8O":364,"12CG2R":88,"5CHDR":69,"6CHOR":355,"15PL1O":34,"PL1":34,"DMO3":389,"6CG2V":390,"6CG2N":391,"6CG2NR":391,"12DCN":391,"12DCNP":391,"6CG2VR":394,"6CG2VO":390,"CAJA1.5":398,"CAJA10":405,"MGN":414,"MGND":414,"10MR1":428,"12BLL":436,"10EN4":74,"10BD1":440,"DMO1":441,"10MA1":451,"10HM5O":15,"CHDN":69,"AG1":459,"S25O":460,"S11O":28,"12BLLO":436,"5ST2O":471,"5HD8O":474,"YP1":479,"DMO4":481,"ME4O":484,"10FP8O":33,"MGNO":141,"12QU1":490,"1QU1":490,"6QU1":490,"6QU1R":490,"QU1":490,"10HR3O":1,"MA5M":492,"MA5C":493,"RY5":119,"SE5":125,"12MR1":504,"EN1O":122,"12ES2T":506,"6CG2N5":391,"CG2N5":391,"6CHO5":355,"CHO5":510,"6MU1O":514,"BOLSA65":534,"15PL1U":34,"MA3O":128,"6CHOO":355,"15PL1UO":34,"S16":549,"5HM4O":9,"CAJA6":553,"S16O":549,"MR1":555,"10HR3C":1,"10WY1":17,"12PC4+P":14,"12PL1":34,"1CHD":69,"20MR1":561,"20MR4":562,"5HE8A":1003,"6HG8":565,"6HK8":1002,"CA1":568,"CH2":569,"CHD":69,"FP2":571,"FR1":572,"HOJ":573,"MA1":574,"PS12":575,"PS5":576,"S13":28,"S19M":26,"S25M":30,"SR16":549,"TO1":581,"TS01":582,"5HD8A":1000,"5HD8+P":1001,"10WY1M":1004,"10WY1T":1004,"S26Caf":1006,"18PL1":34,"IN16":473,"MU1":50};

  /* Código del crudo → clave de Producción. Primero la tabla de PROM_VD, después las claves
     madre de Pedidos, el código mismo o la clave de la presentación. */
  function claveDe(cod, madres) {
    const porClave = new Map(D.productos().map((p) => [String(p.clave).toUpperCase(), p.clave]));
    const porCodigo = new Map(D.productos().filter((p) => p.codigo).map((p) => [String(p.codigo), p.clave]));
    const c2 = CODIGO_PROD[cod] ?? CODIGO_PROD[String(cod).toUpperCase()];
    if (c2 != null && porCodigo.has(String(c2))) return porCodigo.get(String(c2));
    const m = (madres && madres.mapa || {})[cod];
    const pres = D.presentacionDe ? D.presentacionDe(cod) : null;
    for (const c of [m, cod, pres && pres.clave]) {
      if (!c) continue;
      if (porCodigo.has(String(c))) return porCodigo.get(String(c));
      if (porClave.has(String(c).toUpperCase())) return porClave.get(String(c).toUpperCase());
    }
    return null;
  }
  /* Promedio por clave en el orden de Producción (lunes a domingo), igual que PROM_VD:
     se suman los códigos de la clave madre (AM), se cuentan los días de ese día de la semana
     en que salió cualquiera de ellos (AJ) y AL = REDONDEAR.MAS(AM / AJ). Con datos viejos,
     sin máscaras de semanas, cada código se promedia con sus propios días y se suman. */
  const bits = (n) => { let c = 0; while (n) { c += n & 1; n >>>= 1; } return c; };
  function calcular(prom, madres) {
    const suma = {}, sin = [];
    const conMasc = !!prom.mascaras;
    Object.entries(prom.porCodigo || {}).forEach(([cod, s]) => {
      const cl = claveDe(cod, madres);
      if (!cl) { sin.push(cod); return; }
      const v = suma[cl] || (suma[cl] = { am: [0, 0, 0, 0, 0, 0, 0], mk: [0, 0, 0, 0, 0, 0, 0], p: [0, 0, 0, 0, 0, 0, 0], cods: [] });
      const dias = (prom.diasCod || {})[cod] || prom.dias;
      const mk = (prom.mascaras || {})[cod] || [];
      s.forEach((x, w) => {
        v.am[w] += Number(x) || 0;
        v.mk[w] |= mk[w] || 0;
        if (dias[w]) v.p[w] += (Number(x) || 0) / dias[w];
      });
      v.cods.push(cod);
    });
    const out = {};
    Object.entries(suma).forEach(([cl, v]) => {
      const al = v.am.map((am, w) => { const aj = bits(v.mk[w]); return aj ? Math.ceil(am / aj - 1e-9) : 0; });
      // índice de Producción i (0 = lunes) → día de JS w = (i + 1) % 7
      out[cl] = { fila: D.DIAS.map((_, i) => (conMasc ? al[(i + 1) % 7] : Math.round(v.p[(i + 1) % 7]))), cods: v.cods };
    });
    return { porClave: out, sin };
  }
  /* Aplica los promedios. Guarda los anteriores para poder deshacer y deja anotado cuándo, cuántas
     claves cambiaron y si fue automático, para avisarlo en Promedios. */
  function aplicar(porClave, auto) {
    const antes = JSON.parse(JSON.stringify(D.estado.prom || {}));
    let n = 0, cambian = 0;
    Object.entries(porClave).forEach(([cl, v]) => {
      const a = (antes[cl] || []).map((x) => Math.round(x || 0));
      if (v.fila.some((x, i) => x !== (a[i] || 0))) cambian++;
      D.estado.prom[cl] = v.fila.slice(); n++;
    });
    D.guardarProm();
    const g = guardado();
    grabarJ(CACHE, { ...g, aplicado: g.prom && g.prom._u, aplicadoInfo: { cuando: new Date().toISOString(), n, cambian, auto: !!auto, desde: g.prom && g.prom.desde, hasta: g.prom && g.prom.hasta, antes } });
    return n;
  }
  function deshacer() {
    const g = guardado(), info = g.aplicadoInfo; if (!info || !info.antes) return false;
    D.estado.prom = info.antes; D.guardarProm();
    grabarJ(CACHE, { ...g, aplicadoInfo: { ...info, deshecho: new Date().toISOString(), antes: null } });
    return true;
  }
  /* Automático: si hay promedios nuevos (de Documentos o de la nube de Pedidos) que todavía no se
     aplicaron, se aplican solos. Devuelve la info del aplicado o null. */
  async function autoAplicar(sinTraer) {
    if (!sinTraer) await traer(); else { const g = guardado(); grabarJ(CACHE, { ...g, prom: mejor(g.prom, (leerJ('rz.promCrudos', {}) || {}).promedios) }); }
    const g = guardado();
    if (!g.prom || !g.prom._u || g.aplicado === g.prom._u) return null;
    if (g.aplicadoInfo && g.aplicadoInfo.deshecho && g.aplicadoInfo.ref === g.prom._u) return null;
    aplicar(calcular(g.prom, g.madres).porClave, true);
    const g2 = guardado(); grabarJ(CACHE, { ...g2, aplicadoInfo: { ...g2.aplicadoInfo, ref: g.prom._u } });
    return guardado().aplicadoInfo;
  }

  raiz.PromCrudos = { traer, guardado, calcular, aplicar, deshacer, autoAplicar, estado, _claveDe: claveDe };
})(window);
