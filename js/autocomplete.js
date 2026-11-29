/*
 * autocomplete.js — completa o deck automaticamente seguindo boas práticas de
 * construção de Commander (EDH).
 *
 * Template-alvo (100 cartas = 99 + comandante):
 *    38  Terrenos (mix de utilitários + básicos nas cores do deck)
 *    10  Ramp (aceleração de mana)
 *    10  Compra de cartas
 *    10  Remoção pontual
 *     3  Board wipes (remoção em massa)
 *    ~29 Tema / sinergia (preenchido pelos temas detectados nas criaturas)
 *
 * Regras respeitadas:
 *   - Singleton: no máx. 1 cópia de cada carta não-básica.
 *   - Identidade de cor do deck (id<=): nada que gaste mana fora das cores.
 *   - Prioriza a(s) coleção(ões) das criaturas; completa com staples de
 *     qualquer coleção quando a coleção não tem cartas suficientes.
 *
 * Exposto como window.AutoDeck. Depende de window.Scryfall e window.Suggest.
 */
(function () {
  "use strict";

  const DECK_SIZE = 100;
  const TEMPLATE = { lands: 38, ramp: 10, draw: 10, removal: 10, wipes: 3 };

  const BASIC_BY_COLOR = { w: "Plains", u: "Island", b: "Swamp", r: "Mountain", g: "Forest" };

  // --- Classificação de cartas já no deck (heurística por texto) ------------

  function oracle(card) {
    let t = (card.oracle_text || "").toLowerCase();
    if (card.card_faces) for (const f of card.card_faces) t += " " + (f.oracle_text || "").toLowerCase();
    return t;
  }
  const isLand = (c) => /land/i.test(c.type_line || "");
  const isWipe = (c) => /destroy all|exile all|destroy each|all creatures get|each player sacrifices/.test(oracle(c));
  const isRemoval = (c) =>
    /destroy target|exile target|deal \d+ damage to (target|any)|return target .*to .*hand|fight target/.test(oracle(c));
  const isRamp = (c) =>
    !isLand(c) && /(add \{)|(search your library for .*(land|basic))|treasure token/.test(oracle(c));
  const isDraw = (c) => /draw [\w-]+ cards?|draw a card/.test(oracle(c));

  // Conta quantas cartas de cada função já existem no deck.
  function existingRoles(entries) {
    const r = { lands: 0, ramp: 0, draw: 0, removal: 0, wipes: 0 };
    for (const e of entries) {
      const c = e.card;
      if (isLand(c)) r.lands += e.qty;
      else if (isWipe(c)) r.wipes += e.qty;
      else if (isRemoval(c)) r.removal += e.qty;
      else if (isRamp(c)) r.ramp += e.qty;
      else if (isDraw(c)) r.draw += e.qty;
    }
    return r;
  }

  function totalCards(entries) {
    return entries.reduce((s, e) => s + e.qty, 0);
  }

  // --- Busca com preferência de coleção ------------------------------------

  // Busca cartas para uma "função", preferindo a coleção do deck e caindo para
  // qualquer coleção (dentro das cores) quando necessário.
  async function fetchRole(core, colorScope, setScope, need, exclude) {
    const out = [];
    const queries = [];
    if (setScope) queries.push(`${core} ${colorScope} ${setScope}`.trim());
    queries.push(`${core} ${colorScope}`.trim());

    for (const q of queries) {
      if (out.length >= need) break;
      let res;
      try {
        res = await Scryfall.search(q, { order: "edhrec" });
      } catch (_) {
        continue;
      }
      for (const card of res.cards) {
        if (out.length >= need) break;
        if (exclude.has(card.id)) continue;
        exclude.add(card.id);
        out.push(card);
      }
    }
    return out;
  }

  // Cache de cartas básicas (Plains, Island...).
  const basicCache = new Map();
  async function basicCard(name) {
    if (basicCache.has(name)) return basicCache.get(name);
    const res = await Scryfall.search(`!"${name}"`, { order: "name" });
    const card = res.cards[0] || null;
    basicCache.set(name, card);
    return card;
  }

  /**
   * Monta o plano de autocomplete (não altera o deck; devolve o que adicionar).
   * @returns {Promise<{ok, reason?, plan?, summary?, totalAfter?}>}
   */
  async function build(entries, opts = {}) {
    // opts (fluxo com comandante): { forceLetters, requireCreatures:false,
    // remaining:{land,ramp,draw,removal,wipe}, commander }. Sem opts → legado.
    const a = Suggest.analyze(entries, opts);
    if (!a.ok) return a;

    const colorScope = a.letters ? `id<=${a.letters}` : "id=c";
    const setScope = a.collectionCodes && a.collectionCodes.length
      ? `(${a.collectionCodes.map((s) => `set:${s}`).join(" or ")})`
      : "";

    // O comandante ocupa a 100ª carta.
    const slots = DECK_SIZE - (opts.commander ? 1 : 0);
    let budget = slots - totalCards(entries);
    if (budget <= 0) {
      return { ok: true, plan: [], summary: [], totalAfter: totalCards(entries), alreadyFull: true };
    }

    const exclude = new Set(entries.map((e) => e.card.id));
    // Faltas por função: vindas da estrutura (preferido) ou da heurística legada.
    const rem = opts.remaining || null;
    const existing = existingRoles(entries);
    const plan = [];
    const summary = [];

    const take = (n) => Math.max(0, Math.min(n, budget));

    // 1) Terrenos primeiro: a base de mana é a maior prioridade.
    const landNeed = take(rem ? rem.land : TEMPLATE.lands - existing.lands);
    if (landNeed > 0) {
      const nonbasicTarget = Math.min(landNeed, 14);
      const nb = await fetchRole("t:land -t:basic", colorScope, setScope, nonbasicTarget, exclude);
      for (const c of nb) plan.push({ role: "Terrenos (utilitários)", card: c, qty: 1 });
      budget -= nb.length;
      if (nb.length) summary.push({ role: "Terrenos (utilitários)", count: nb.length });

      let basicsNeed = Math.min(landNeed - nb.length, budget);
      if (basicsNeed > 0) {
        const colors = a.letters ? a.letters.split("") : [];
        const names = colors.length ? colors.map((c) => BASIC_BY_COLOR[c]) : ["Wastes"];
        // Distribui o mais uniforme possível entre as cores.
        const perColor = names.map(() => Math.floor(basicsNeed / names.length));
        for (let i = 0; i < basicsNeed % names.length; i++) perColor[i]++;

        let basicsAdded = 0;
        for (let i = 0; i < names.length; i++) {
          if (perColor[i] <= 0) continue;
          const card = await basicCard(names[i]);
          if (!card) continue;
          plan.push({ role: "Terrenos básicos", card, qty: perColor[i] });
          basicsAdded += perColor[i];
        }
        budget -= basicsAdded;
        if (basicsAdded) summary.push({ role: "Terrenos básicos", count: basicsAdded });
      }
    }

    // 2) Funções não-terreno: ramp, compra, remoção, board wipes.
    const spellRoles = [
      { role: "Ramp", core: "otag:ramp", need: rem ? rem.ramp : TEMPLATE.ramp - existing.ramp },
      { role: "Compra de cartas", core: "otag:card-advantage", need: rem ? rem.draw : TEMPLATE.draw - existing.draw },
      { role: "Remoção pontual", core: "otag:removal -otag:board-wipe", need: rem ? rem.removal : TEMPLATE.removal - existing.removal },
      { role: "Board wipes", core: "otag:board-wipe", need: rem ? rem.wipe : TEMPLATE.wipes - existing.wipes },
    ];
    for (const r of spellRoles) {
      if (budget <= 0) break;
      const need = take(r.need);
      if (need <= 0) continue;
      const cards = await fetchRole(r.core, colorScope, setScope, need, exclude);
      for (const c of cards) plan.push({ role: r.role, card: c, qty: 1 });
      budget -= cards.length;
      if (cards.length) summary.push({ role: r.role, count: cards.length });
    }

    // 3) Sinergia / tema: preenche o restante com os temas detectados.
    if (budget > 0) {
      let synergyAdded = 0;
      for (const theme of a.themes) {
        if (budget <= 0) break;
        let res;
        try {
          res = await Scryfall.search(theme.query, { order: "edhrec" });
        } catch (_) {
          continue;
        }
        for (const card of res.cards) {
          if (budget <= 0) break;
          if (exclude.has(card.id)) continue;
          exclude.add(card.id);
          plan.push({ role: "Sinergia / tema", card, qty: 1, reason: theme.reason });
          budget--;
          synergyAdded++;
        }
      }
      if (synergyAdded) summary.push({ role: "Sinergia / tema", count: synergyAdded });
    }

    return {
      ok: true,
      plan,
      summary,
      analysis: a,
      totalAfter: slots - budget,
    };
  }

  window.AutoDeck = { build, DECK_SIZE, TEMPLATE };
})();
