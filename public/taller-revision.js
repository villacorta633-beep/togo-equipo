// ══ REVISIÓN TÉCNICA DE TRABAJOS ═════════════════════════════════════════════
// Para cada trabajo grande: ¿hay datos que lo respalden o algo que conviene aclarar antes
// de aprobar el pago? Se mira con criterios objetivos y medibles:
//   1. Vida útil   — ¿la misma pieza ya se había cambiado hace poco (días o km)?
//   2. Costo       — ¿cuesta mucho más de lo que suele costar ese trabajo en la flota?
//   3. Alcance     — ¿una sola orden junta muchos sistemas distintos?
//   4. Cercanía    — ¿hubo otros gastos de taller en el mismo vehículo esos mismos días?
//   5. Flota       — ¿el mismo trabajo grande se hizo a varios vehículos en pocas semanas?
//   6. Trazabilidad— ¿tiene N° de proforma/factura y kilometraje?
// "Revisar" no quiere decir que el trabajo esté mal: quiere decir que conviene pedir el
// respaldo (diagnóstico, pieza retirada, km) antes de dar el visto bueno.
(function (global) {
'use strict';
const T = global.Taller || (typeof require !== 'undefined' ? require('./taller.js') : null);
const S = global.TallerSimple || (typeof require !== 'undefined' ? require('./taller-simple.js') : null);

// ── Referencias por trabajo ──────────────────────────────────────────────────
// dias / km: lo mínimo que debería durar ese trabajo en un vehículo de reparto antes de
// volver a necesitarse. Son referencias de taller conservadoras (se marca solo lo que dura
// bastante menos de eso). flota: trabajos caros en los que vale la pena mirar si se
// repiten en varios vehículos a la vez. respaldo: qué pedir para dejarlo documentado.
const REF = {
  moto: {
    motor:        { dias: 365, km: 20000, flota: true, respaldo: 'Medición de compresión antes del arreglo y foto del pistón y del cilindro retirados (se ve el desgaste o el rayado).' },
    embrague:     { dias: 240, km: 15000, flota: true, respaldo: 'Discos de embrague retirados: se mide su espesor contra el de los nuevos.' },
    distribucion: { dias: 240, km: 15000, flota: true, respaldo: 'Cadenilla y tensor retirados; el mecánico debería poder mostrar el estiramiento o el desgaste de las guías.' },
    caja:         { dias: 365, km: 25000, flota: true, respaldo: 'Pieza retirada de la caja (eje, desplazador o selector) con el daño visible.' },
    kit:          { dias: 180, km: 12000, respaldo: 'Foto del piñón y la corona retirados: los dientes gastados terminan en punta.' },
    carburador:   { dias: 150, km: 10000, respaldo: 'Gomas retiradas del carburador (émbolo, diafragma): se ven rotas o endurecidas.' },
    frenos:       { dias: 60,  km: 5000,  respaldo: 'Pastillas o balatas retiradas, para ver cuánto material les quedaba.' },
    suspension:   { dias: 365, km: 20000, respaldo: 'Foto de la fuga de aceite del telescopio o del retén retirado.' },
    electrico:    { dias: 150, km: 10000, respaldo: 'Medición de la batería y del sistema de carga antes de cambiar piezas.' },
    llantas:      { dias: 120, km: 8000,  respaldo: 'Foto de la llanta retirada (dibujo gastado o daño).' },
    carroceria:   { dias: 180, respaldo: 'Foto de la pieza rota o de la soldadura antes del arreglo.' },
  },
  furgon: {
    motor:        { dias: 730, km: 80000, flota: true, respaldo: 'Diagnóstico escrito (compresión, consumo de aceite o recalentamiento) y fotos de la culata o las piezas retiradas.' },
    distribucion: { dias: 730, km: 50000, flota: true, respaldo: 'Kilometraje del cambio anterior y la correa retirada.' },
    retenes:      { dias: 365, km: 30000, respaldo: 'Foto de la fuga de aceite antes del arreglo.' },
    enfriamiento: { dias: 365, km: 30000, respaldo: 'Diagnóstico de la temperatura o de la fuga, y la pieza retirada.' },
    embrague:     { dias: 540, km: 40000, flota: true, respaldo: 'Disco de embrague retirado (espesor y estado del plato).' },
    caja:         { dias: 540, km: 40000, flota: true, respaldo: 'Pieza retirada con el daño visible.' },
    suspension:   { dias: 365, km: 30000, respaldo: 'Pieza retirada (bujes rotos, amortiguador con fuga, rótula con juego).' },
    frenos:       { dias: 120, km: 15000, respaldo: 'Pastillas o zapatas retiradas, para ver el material que les quedaba.' },
    electrico:    { dias: 365, km: 30000, respaldo: 'Medición del alternador y la batería antes de cambiar piezas.' },
    llantas:      { dias: 365, km: 40000, respaldo: 'Foto de las llantas retiradas.' },
  },
};

// Sistemas que se revisan juntos en un diagnóstico serio
const RELACION = {
  moto: [['motor', 'distribucion', 'embrague', 'caja', 'carburador']],
  furgon: [['motor', 'distribucion', 'retenes', 'enfriamiento'], ['embrague', 'caja']],
};

const fmt0 = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 });
const bs = v => 'Bs ' + fmt0.format(Math.round(v));
const COMBUSTIBLE = ['GASOLINA', 'GNV'];
const mediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const nombreCorto = t => t.nombre.split(':')[0].toLowerCase();

// Datos de toda la flota que se calculan una vez por contexto: trabajos de cada vehículo y
// el costo habitual (mediana) de cada trabajo grande por tipo de vehículo.
const CACHE = new WeakMap();
function base(ctx) {
  if (CACHE.has(ctx)) return CACHE.get(ctx);
  const trab = new Map(), costos = { moto: {}, furgon: {} };
  ctx.veh.forEach((v, placa) => {
    const tr = S.trabajosDe(ctx, placa).sort((a, b) => a.dia - b.dia);
    trab.set(placa, tr);
    tr.filter(r => r.grande).forEach(r => (costos[v.tipo][r.que[0].id] ??= []).push(r.monto));
  });
  const ref = {};
  Object.entries(costos).forEach(([tipo, m]) => { ref[tipo] = {}; Object.entries(m).forEach(([id, a]) => { ref[tipo][id] = { mediana: mediana(a), n: a.length }; }); });
  const b = { trab, costo: ref };
  CACHE.set(ctx, b);
  return b;
}

// Kilometraje del trabajo: el de la fila o el más cercano registrado en ±20 días
function kmDe(v, r) {
  if (+r.km > 0) return +r.km;
  let mejor = null;
  v.filas.forEach(x => { if (+x.km > 0 && Math.abs(x.dia - r.dia) <= 20 && (!mejor || Math.abs(x.dia - r.dia) < Math.abs(mejor.dia - r.dia))) mejor = x; });
  return mejor ? +mejor.km : null;
}

// ── Revisión de un trabajo grande ────────────────────────────────────────────
// Devuelve { nivel: 'conforme'|'observar'|'revisar', puntos, a_favor, aclarar, pedir }
function revisar(ctx, placa, r) {
  const v = ctx.veh.get(placa), b = base(ctx), tr = b.trab.get(placa) || [];
  const t = r.que[0], ref = REF[v.tipo][t.id] || {};
  const aFavor = [], aclarar = [], faltan = [];
  let puntos = 0;
  const km = kmDe(v, r);

  // 1) Vida útil: la última vez que se hizo el mismo trabajo principal en este vehículo
  const antes = tr.filter(x => x.grande && x.dia < r.dia - 7 && x.que[0].id === t.id);
  const prev = antes[antes.length - 1];
  if (prev) {
    const dias = r.dia - prev.dia, kmPrev = kmDe(v, prev);
    const kmUso = km && kmPrev && km > kmPrev ? km - kmPrev : null;
    const corto = (ref.dias && dias < ref.dias) || (ref.km && kmUso != null && kmUso < ref.km * 0.6);
    const muyCorto = (ref.dias && dias < ref.dias / 2) || (ref.km && kmUso != null && kmUso < ref.km * 0.3);
    const dur = `${fmt0.format(dias)} días${kmUso != null ? ` y ${fmt0.format(kmUso)} km` : ''}`;
    if (corto) {
      puntos += muyCorto ? 3 : 2;
      aclarar.push(`El mismo trabajo (${nombreCorto(t)}) ya se había hecho el ${T.fechaCorta(prev.dia)} por ${bs(prev.monto)}: duró ${dur}. Como referencia, debería durar al menos ${ref.dias ? fmt0.format(ref.dias) + ' días' : ''}${ref.dias && ref.km ? ' o ' : ''}${ref.km ? fmt0.format(ref.km) + ' km' : ''}. Hay que saber qué causó que falle de nuevo tan pronto.`);
    } else aFavor.push(`La vez anterior que se hizo este trabajo fue el ${T.fechaCorta(prev.dia)} (hace ${dur}): está dentro de la vida normal de la pieza.`);
  } else {
    const hist = r.dia - v.primero;
    aFavor.push(hist >= (ref.dias || 365) ? `Es la primera vez que se registra este trabajo en ${fmt0.format(Math.round(hist / 30.44))} meses de historial del vehículo.` : `No hay un trabajo igual antes en el registro (el historial del vehículo es de ${fmt0.format(Math.max(1, Math.round(hist / 30.44)))} meses).`);
  }

  // 2) Costo frente a lo habitual en la flota (con al menos 5 casos para comparar)
  const c = b.costo[v.tipo][t.id];
  if (c && c.n >= 5 && c.mediana > 0) {
    // Una orden que junta varios sistemas cuesta más que el trabajo principal solo: se le da más margen
    const x = r.monto / c.mediana, amplia = r.que.length >= 3, alto = amplia ? 2 : 1.6, medio = amplia ? 1.6 : 1.3;
    const ademas = amplia ? ` La orden incluye además ${r.que.slice(1).map(nombreCorto).join(', ')}, así que se espera algo más, pero no tanto.` : '';
    if (x >= alto) { puntos += 2; aclarar.push(`Costó ${bs(r.monto)}, ${x.toFixed(1).replace('.', ',')} veces lo que suele costar este trabajo en la flota (mediana ${bs(c.mediana)} en ${c.n} casos).${ademas} Pedir el detalle de repuestos con precios.`); }
    else if (x >= medio) { puntos += 1; aclarar.push(`Costó ${bs(r.monto)}, algo por encima de lo habitual para este trabajo (mediana ${bs(c.mediana)} en ${c.n} casos).${amplia ? ' Puede explicarse porque la orden incluye otros sistemas.' : ''}`); }
    else aFavor.push(`El costo está dentro de lo habitual para este trabajo en la flota (mediana ${bs(c.mediana)} en ${c.n} casos).`);
  }

  // 3) Alcance: muchos sistemas distintos en una sola orden
  if (r.que.length >= 4) { puntos += 1; aclarar.push(`Una sola orden incluye ${r.que.length} sistemas distintos (${r.que.map(nombreCorto).join(', ')}). Cada uno debería tener su motivo: pedir el diagnóstico que justificó cada pieza.`); }

  // 4) Cercanía: otros gastos de taller del mismo vehículo en ±7 días. Los del mismo día son
  //    la misma orden (en furgones la mano de obra y los repuestos se facturan por separado).
  const cerca = (v.filas || []).filter(x => x !== r && x.dia !== r.dia && !COMBUSTIBLE.includes(x.tipo) && x.tipo !== 'OTROS GASTOS' && Math.abs(x.dia - r.dia) <= 7);
  const sumaCerca = cerca.reduce((s, x) => s + x.monto, 0);
  if (cerca.length >= 2 || (cerca.length && sumaCerca >= 300)) {
    puntos += 1;
    aclarar.push(`En los 7 días alrededor hubo ${cerca.length === 1 ? 'otro gasto de taller' : cerca.length + ' gastos de taller más'} en este vehículo (${bs(sumaCerca)}): ${cerca.slice(0, 3).map(x => `${T.fechaCorta(x.dia)} ${bs(x.monto)}`).join(', ')}. Ver si son parte del mismo arreglo y sumarlos para evaluarlo completo.`);
  }

  // 4b) Otra reparación grande (de otro sistema) en el mismo vehículo en los 30 días anteriores
  //     Solo entre sistemas relacionados (un diagnóstico del motor debería ver también la distribución,
  //     el embrague o la caja); una llanta después de la suspensión no tiene que ver.
  const grupo = id => (RELACION[v.tipo].find(g => g.includes(id)) || [id]);
  const reciente = tr.filter(x => x.grande && x !== r && x.dia < r.dia && r.dia - x.dia <= 30 && x.que[0].id !== t.id && grupo(t.id).includes(x.que[0].id));
  if (reciente.length) {
    puntos += 1;
    const x = reciente[reciente.length - 1];
    aclarar.push(`${r.dia - x.dia} días antes este vehículo tuvo otra reparación grande (${nombreCorto(x.que[0])}, ${T.fechaCorta(x.dia)}, ${bs(x.monto)}). Ver si la falla de ahora debió verse en ese diagnóstico.`);
  }

  // 5) Flota: el mismo trabajo grande en otros vehículos del mismo tipo en ±30 días
  if (ref.flota) {
    const otros = [];
    b.trab.forEach((rs, p) => {
      if (p === placa || ctx.veh.get(p).tipo !== v.tipo) return;
      if (rs.some(x => x.grande && x.que[0].id === t.id && Math.abs(x.dia - r.dia) <= 30)) otros.push(p);
    });
    if (otros.length >= 2) {
      puntos += 1;
      aclarar.push(`En el mismo mes se hizo este mismo trabajo a ${otros.length} vehículos más (${otros.join(', ')}). Puede ser normal si tienen edad y recorrido parecidos, pero conviene comparar los diagnósticos.`);
    }
  }

  // 6) Trazabilidad
  if (!r.doc) faltan.push('No tiene N° de proforma o factura en el registro.');
  if (!km) faltan.push('No hay kilometraje cerca de esta fecha: no se puede saber cuánto duró la pieza.');
  if (r.doc && km) aFavor.push(`Tiene N° de documento (${r.doc}) y kilometraje (${fmt0.format(km)} km).`);

  const nivel = puntos >= 3 ? 'revisar' : puntos >= 1 ? 'observar' : 'conforme';
  const pedir = [...new Set([ref.respaldo, ...r.que.slice(1, 3).map(q => (REF[v.tipo][q.id] || {}).respaldo)].filter(Boolean))];
  if (faltan.length) pedir.push('Que la proforma lleve la placa, el kilometraje y la firma del conductor.');
  return { nivel, puntos, aFavor, aclarar, faltan, pedir, km };
}

// ── Revisión de todos los trabajos grandes del período ───────────────────────
function revisionPeriodo(ctx, placas, desde) {
  const out = [];
  placas.forEach(placa => S.trabajosDe(ctx, placa, desde).filter(r => r.grande).forEach(r => out.push({ placa, r, rev: revisar(ctx, placa, r) })));
  return out.sort((a, b) => b.rev.puntos - a.rev.puntos || b.r.monto - a.r.monto);
}

// ── Controles para el próximo trabajo grande, según lo que se encontró ───────
function controles(revs, tipo) {
  const c = [];
  const hay = re => revs.some(x => x.rev.aclarar.some(t => re.test(t)));
  c.push('Antes de aprobar un trabajo grande, pedir el diagnóstico por escrito: qué falla, cómo se comprobó y qué piezas hacen falta.');
  c.push('Que el taller devuelva las piezas retiradas (o sus fotos con la placa visible) junto con la proforma; se guardan hasta aprobar el pago.');
  if (hay(/ya se había hecho/)) c.push('Si una pieza vuelve a fallar antes de su vida normal, pedir que el taller explique por escrito la causa antes de aprobar el nuevo cambio.');
  if (hay(/veces lo que suele costar|por encima de lo habitual/)) c.push(`Para trabajos de más de ${tipo === 'furgon' ? 'Bs 2.000' : 'Bs 1.000'}, pedir una segunda cotización antes de aprobar.`);
  if (hay(/sistemas distintos/)) c.push('Aprobar cada sistema por separado (motor, frenos, transmisión…): que cada pieza de la proforma tenga su motivo.');
  if (hay(/otra reparación grande/)) c.push('Cuando un vehículo entra al taller por una reparación grande, pedir que el diagnóstico revise todo el sistema (motor, embrague y caja), para no volver a abrirlo a las pocas semanas.');
  if (hay(/gastos de taller más|otro gasto de taller/)) c.push('Juntar en una sola orden los gastos del mismo arreglo, para ver el costo completo de cada reparación.');
  if (hay(/a \d+ vehículos más/)) c.push('Cuando varios vehículos necesitan la misma reparación grande a la vez, comparar sus diagnósticos y, si hace falta, pedir la opinión de otro taller en uno de ellos.');
  if (revs.some(x => x.rev.faltan.length)) c.push('Exigir que cada proforma tenga placa, kilometraje y firma del conductor: sin kilometraje no se puede medir cuánto dura cada reparación.');
  return c;
}

const NIVEL = {
  conforme: { t: 'Conforme', c: 'var(--green)', d: 'Los datos respaldan el trabajo.' },
  observar: { t: 'Con observaciones', c: 'var(--amber)', d: 'Hay un punto que conviene aclarar.' },
  revisar:  { t: 'Revisar', c: 'var(--red)', d: 'Varios puntos para aclarar antes de dar el visto bueno.' },
};

const api = { REF, NIVEL, revisar, revisionPeriodo, controles };
global.TallerRevision = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
