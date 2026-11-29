/*
 * roles.js — classificação de uma carta para o builder.
 *
 * Dois níveis:
 *  - BUCKET do template (metas da estrutura): land, ramp, draw, removal, wipe,
 *    theme. "theme" agrega tudo que não tem uma função de mana/interação
 *    detectável (criaturas, artefatos, encantamentos, planeswalkers, batalhas…).
 *  - DETALHE (exibição e reclassificação): além das funções acima, separa o
 *    "theme" pelo TIPO real da carta (creature, artifact, enchantment,
 *    planeswalker, battle, other) — assim um artefato não aparece como criatura.
 *
 * A detecção de função vem antes do tipo (uma pedra de mana é "ramp", não
 * "artifact"), espelhando a heurística de js/aibuild.js.
 *
 * Exposto como window.Roles.
 */
window.Roles = (function () {
  "use strict";

  // Buckets do template (terrenos primeiro, tema por último).
  const ROLES = ["land", "ramp", "draw", "removal", "wipe", "theme"];

  const LABELS = {
    land: "Terrenos",
    ramp: "Ramp",
    draw: "Compra",
    removal: "Remoção",
    wipe: "Board wipe",
    theme: "Tema / sinergia",
  };

  // Papéis detalhados (exibição e seletor de reclassificação).
  const DETAIL_ROLES = [
    "land", "ramp", "draw", "removal", "wipe",
    "creature", "artifact", "enchantment", "planeswalker", "battle", "other",
  ];

  const DETAIL_LABELS = {
    land: "Terrenos",
    ramp: "Ramp",
    draw: "Compra",
    removal: "Remoção",
    wipe: "Board wipe",
    creature: "Criaturas",
    artifact: "Artefatos",
    enchantment: "Encantamentos",
    planeswalker: "Planeswalkers",
    battle: "Batalhas",
    other: "Outros",
  };

  // Mapeia um papel detalhado para o bucket do template (tipos → "theme").
  function bucketOf(detail) {
    return ROLES.includes(detail) ? detail : "theme";
  }

  // Texto de regras da carta (Scryfall usa oracle_text; a base local usa text).
  function oracleOf(card) {
    let txt = card.oracle_text || card.text || "";
    if (card.card_faces) {
      for (const f of card.card_faces) txt += " " + (f.oracle_text || "");
    }
    return txt.toLowerCase();
  }

  // Papel detalhado: função pelo texto; se não houver, classifica pelo tipo.
  function detailOf(card) {
    const t = (card.type_line || "").toLowerCase();
    const x = oracleOf(card);
    if (t.includes("land")) return "land";
    if (/destroy all|exile all|destroy each|all creatures/.test(x)) return "wipe";
    if (/destroy target|exile target|deals? \d+ damage to (target|any)|counter target|return target .*to .*hand|fight/.test(x)) return "removal";
    if (/(add \{)|search your library for .*(land|basic)|treasure token|create .*treasure/.test(x)) return "ramp";
    if (/draw [\w-]+ cards?|draw a card/.test(x)) return "draw";
    // Sem função específica → classifica pelo tipo principal.
    if (t.includes("creature")) return "creature";
    if (t.includes("planeswalker")) return "planeswalker";
    if (t.includes("battle")) return "battle";
    if (t.includes("artifact")) return "artifact";
    if (t.includes("enchantment")) return "enchantment";
    return "other";
  }

  // Bucket do template (6 funções) — usado para as metas da estrutura.
  function of(card) {
    return bucketOf(detailOf(card));
  }

  return { of, detailOf, bucketOf, ROLES, LABELS, DETAIL_ROLES, DETAIL_LABELS };
})();
