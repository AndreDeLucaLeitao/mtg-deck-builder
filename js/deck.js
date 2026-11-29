/*
 * deck.js — modelo do deck em memória + persistência no navegador.
 *
 * Guarda as cartas por id, com quantidade. Salva/recupera do localStorage.
 * Exposto como `window.Deck`.
 */
(function () {
  "use strict";

  const STORAGE_KEY = "mtg-deck-builder:deck";

  const state = {
    name: "Novo Deck",
    // id -> { card, qty }
    cards: new Map(),
  };

  function save() {
    const payload = {
      name: state.name,
      cards: Array.from(state.cards.values()).map((e) => ({
        qty: e.qty,
        card: slimCard(e.card),
      })),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {
      /* localStorage pode falhar em modo privado; ignoramos. */
    }
  }

  // Guarda só o necessário da carta para o localStorage não estourar.
  // Inclui oracle_text/keywords pois alimentam a análise de sinergia.
  function slimCard(card) {
    return {
      id: card.id,
      name: card.name,
      type_line: card.type_line,
      cmc: card.cmc,
      mana_cost: card.mana_cost,
      colors: card.colors,
      color_identity: card.color_identity,
      keywords: card.keywords,
      oracle_text: card.oracle_text,
      power: card.power,
      toughness: card.toughness,
      set: card.set,
      set_name: card.set_name,
      image_uris: card.image_uris,
      card_faces: card.card_faces
        ? card.card_faces.map((f) => ({
            image_uris: f.image_uris,
            oracle_text: f.oracle_text,
            type_line: f.type_line,
          }))
        : undefined,
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const payload = JSON.parse(raw);
      state.name = payload.name || "Novo Deck";
      state.cards = new Map(
        (payload.cards || []).map((e) => [e.card.id, { card: e.card, qty: e.qty }])
      );
    } catch (_) {
      /* dados corrompidos: começa vazio. */
    }
  }

  function add(card, n = 1) {
    const existing = state.cards.get(card.id);
    if (existing) existing.qty += n;
    else state.cards.set(card.id, { card, qty: n });
    save();
  }

  function remove(cardId, n = 1) {
    const existing = state.cards.get(cardId);
    if (!existing) return;
    existing.qty -= n;
    if (existing.qty <= 0) state.cards.delete(cardId);
    save();
  }

  function qtyOf(cardId) {
    const e = state.cards.get(cardId);
    return e ? e.qty : 0;
  }

  function totalCards() {
    let t = 0;
    for (const e of state.cards.values()) t += e.qty;
    return t;
  }

  function entries() {
    return Array.from(state.cards.values());
  }

  function setName(name) {
    state.name = name;
    save();
  }

  function getName() {
    return state.name;
  }

  function clear() {
    state.cards.clear();
    save();
  }

  // Categoria simples a partir do type_line, para agrupar no painel.
  function categoryOf(card) {
    const t = (card.type_line || "").toLowerCase();
    if (t.includes("creature")) return "Criaturas";
    if (t.includes("land")) return "Terrenos";
    if (t.includes("planeswalker")) return "Planeswalkers";
    if (t.includes("instant")) return "Instantâneas";
    if (t.includes("sorcery")) return "Feitiços";
    if (t.includes("artifact")) return "Artefatos";
    if (t.includes("enchantment")) return "Encantamentos";
    return "Outros";
  }

  // Exporta no formato de lista de deck (quantidade + nome), um por linha.
  function toText() {
    return entries()
      .sort((a, b) => a.card.name.localeCompare(b.card.name))
      .map((e) => `${e.qty} ${e.card.name}`)
      .join("\n");
  }

  window.Deck = {
    load,
    add,
    remove,
    qtyOf,
    totalCards,
    entries,
    setName,
    getName,
    clear,
    categoryOf,
    toText,
  };
})();
