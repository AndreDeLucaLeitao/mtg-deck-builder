/*
 * build.js — estado da sessão de "Montar deck".
 *
 * Guarda o modo (simplificado/avançado), o comandante escolhido, as metas por
 * função (a estrutura) e as trocas manuais de função feitas pelo usuário.
 * Fornece as regras de Commander usadas pelo builder: identidade de cor e a
 * classificação final de cada carta (override manual ∥ heurística de Roles).
 *
 * Exposto como window.Build. Depende de window.Roles.
 */
window.Build = (function () {
  "use strict";

  const state = {
    active: false,
    mode: null,            // "simple" | "advanced"
    commander: null,       // carta do comandante
    targets: null,         // { land, ramp, draw, removal, wipe, theme }
    overrides: new Map(),  // cardId -> role (troca manual de função)
  };

  function start(mode) {
    state.active = true;
    state.mode = mode;
    state.commander = null;
    state.targets = null;
    state.overrides = new Map();
  }

  function reset() {
    state.active = false;
    state.mode = null;
    state.commander = null;
    state.targets = null;
    state.overrides = new Map();
  }

  function setCommander(card) { state.commander = card; }
  function setTargets(obj) { state.targets = Object.assign({}, obj); }

  function setOverride(cardId, role) {
    if (!role) state.overrides.delete(cardId);
    else state.overrides.set(cardId, role);
  }

  // Papel DETALHADO de uma carta (para exibição/agrupamento): troca manual do
  // usuário tem prioridade sobre a heurística.
  function roleOf(card) {
    if (state.overrides.has(card.id)) return state.overrides.get(card.id);
    return Roles.detailOf(card);
  }

  // Letras WUBRG da identidade de cor do comandante (ex.: ["W","U"]).
  function identityLetters() {
    return (state.commander && state.commander.color_identity) || [];
  }

  // Regra central do Commander: a identidade de cor da carta deve ser subconjunto
  // da identidade do comandante.
  function isInIdentity(card) {
    const allowed = new Set(identityLetters());
    return (card.color_identity || []).every((c) => allowed.has(c));
  }

  // Progresso por bucket do template: { bucket: { have, target } }. O papel
  // detalhado (ex.: artifact) é agregado no seu bucket (ex.: theme).
  function progress(entries) {
    const out = {};
    for (const r of Roles.ROLES) out[r] = { have: 0, target: (state.targets || {})[r] || 0 };
    for (const e of entries) {
      const bucket = Roles.bucketOf(roleOf(e.card));
      if (!out[bucket]) out[bucket] = { have: 0, target: 0 };
      out[bucket].have += e.qty;
    }
    return out;
  }

  return {
    state,
    start,
    reset,
    setCommander,
    setTargets,
    setOverride,
    roleOf,
    identityLetters,
    isInIdentity,
    progress,
    isActive: () => state.active,
    commander: () => state.commander,
  };
})();
