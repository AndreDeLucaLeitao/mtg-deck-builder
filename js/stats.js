/*
 * stats.js — estatísticas e validação do deck (funções puras).
 * Exposto como window.Stats. Sem dependências de rede.
 */
(function () {
  "use strict";

  const DECK_SIZE = 100;
  const LAND_MIN = 35;
  const LAND_MAX = 40;

  const isLand = (c) => /land/i.test(c.type_line || "");
  const isBasic = (c) => /basic/i.test(c.type_line || "");

  // --- Curva de mana (apenas cartas que não são terreno) -------------------
  // Buckets: 0,1,2,3,4,5,6,7+. Conta por quantidade.
  function manaCurve(entries) {
    const buckets = [0, 0, 0, 0, 0, 0, 0, 0]; // índice 7 = "7+"
    for (const e of entries) {
      if (isLand(e.card)) continue;
      const cmc = Math.floor(e.card.cmc || 0);
      const idx = Math.min(cmc, 7);
      buckets[idx] += e.qty;
    }
    return buckets.map((count, i) => ({
      label: i === 7 ? "7+" : String(i),
      count,
    }));
  }

  // Custo médio de mana das cartas não-terreno.
  function averageCmc(entries) {
    let sum = 0;
    let n = 0;
    for (const e of entries) {
      if (isLand(e.card)) continue;
      sum += (e.card.cmc || 0) * e.qty;
      n += e.qty;
    }
    return n ? sum / n : 0;
  }

  // --- Distribuição por cor ------------------------------------------------
  // Categorias: W, U, B, R, G, Multicolor, Incolor. Conta por quantidade.
  const COLOR_META = {
    W: { label: "Branco", hex: "#f1e6c8" },
    U: { label: "Azul", hex: "#5aa0dd" },
    B: { label: "Preto", hex: "#9a7bc0" },
    R: { label: "Vermelho", hex: "#e06a4e" },
    G: { label: "Verde", hex: "#5bb27a" },
    M: { label: "Multicolor", hex: "#d4af6a" },
    C: { label: "Incolor", hex: "#c3c8d2" },
  };

  function colorBreakdown(entries) {
    const counts = { W: 0, U: 0, B: 0, R: 0, G: 0, M: 0, C: 0 };
    for (const e of entries) {
      const colors = e.card.colors || [];
      let key;
      if (colors.length === 0) key = "C";
      else if (colors.length > 1) key = "M";
      else key = colors[0];
      if (counts[key] === undefined) key = "C";
      counts[key] += e.qty;
    }
    return Object.keys(COLOR_META)
      .map((k) => ({ key: k, label: COLOR_META[k].label, hex: COLOR_META[k].hex, count: counts[k] }))
      .filter((c) => c.count > 0);
  }

  // Identidade de cor do deck (letras WUBRG presentes em color_identity).
  function colorIdentity(entries) {
    const set = new Set();
    for (const e of entries) (e.card.color_identity || []).forEach((c) => set.add(c));
    return ["W", "U", "B", "R", "G"].filter((c) => set.has(c));
  }

  // --- Distribuição por tipo ----------------------------------------------
  function typeBreakdown(entries) {
    const counts = new Map();
    for (const e of entries) {
      const cat = Deck.categoryOf(e.card); // reaproveita a classificação do deck
      counts.set(cat, (counts.get(cat) || 0) + e.qty);
    }
    return [...counts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  }

  function total(entries) {
    return entries.reduce((s, e) => s + e.qty, 0);
  }

  function landCount(entries) {
    return entries.reduce((s, e) => s + (isLand(e.card) ? e.qty : 0), 0);
  }

  // --- Validação das regras / boas práticas --------------------------------
  // status: "ok" | "warn" | "info"
  function validate(entries) {
    const checks = [];
    const t = total(entries);

    checks.push({
      label: "Tamanho do deck",
      status: t === DECK_SIZE ? "ok" : "warn",
      detail: `${t} / ${DECK_SIZE} cartas` + (t < DECK_SIZE ? ` (faltam ${DECK_SIZE - t})` : t > DECK_SIZE ? ` (${t - DECK_SIZE} a mais)` : ""),
    });

    const lands = landCount(entries);
    checks.push({
      label: "Terrenos",
      status: lands >= LAND_MIN && lands <= LAND_MAX ? "ok" : "warn",
      detail: `${lands} terrenos` + (lands < LAND_MIN ? ` (recomendado ${LAND_MIN}–${LAND_MAX})` : lands > LAND_MAX ? ` (recomendado ${LAND_MIN}–${LAND_MAX})` : ""),
    });

    // Singleton: cartas não-básicas com mais de 1 cópia.
    const dupes = entries
      .filter((e) => !isBasic(e.card) && e.qty > 1)
      .map((e) => `${e.card.name} ×${e.qty}`);
    checks.push({
      label: "Singleton",
      status: dupes.length === 0 ? "ok" : "warn",
      detail: dupes.length === 0 ? "Sem cópias duplicadas" : `Duplicatas: ${dupes.join(", ")}`,
    });

    const ci = colorIdentity(entries);
    checks.push({
      label: "Identidade de cor",
      status: "info",
      detail: ci.length ? ci.join("") : "Incolor",
    });

    return checks;
  }

  window.Stats = {
    manaCurve,
    averageCmc,
    colorBreakdown,
    typeBreakdown,
    colorIdentity,
    validate,
    total,
    landCount,
    COLOR_META,
  };
})();
