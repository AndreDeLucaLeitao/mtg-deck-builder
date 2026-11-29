/*
 * suggest.js — motor de sugestão de cartas baseado em análise do deck.
 *
 * Abordagem (somente Scryfall, sem servidor/terceiros):
 *   1. Olha as CRIATURAS do deck e extrai sinais de sinergia:
 *        - tribos (subtipos de criatura: Elf, Goblin, Zombie...)
 *        - mecânicas no texto (contadores +1/+1, sacrifício, tokens, lifegain,
 *          compra de cartas) e palavras-chave (keywords)
 *        - identidade de cor do deck
 *   2. Monta buscas Scryfall para cada tema detectado, ordenadas por
 *      popularidade no EDHREC (order:edhrec) — ou seja, as cartas mais jogadas
 *      que combinam com aquele padrão.
 *   3. Mescla, remove o que já está no deck e devolve sugestões com a
 *      "razão" de cada uma (a lógica por trás da escolha).
 *
 * Exposto como window.Suggest.
 */
(function () {
  "use strict";

  const MIN_CREATURES = 10;

  // Palavras do texto que indicam cada tema → otag/consulta correspondente.
  const MECHANIC_THEMES = [
    {
      key: "counters",
      test: (t) => /\+1\/\+1 counter/.test(t),
      reason: "Contadores +1/+1",
      query: "otag:counters-matter",
    },
    {
      key: "sacrifice",
      test: (t) => /\bsacrifice\b/.test(t) || /\bdies\b/.test(t),
      reason: "Sacrifício / Aristocrats",
      query: "otag:sacrifice-outlet",
    },
    {
      key: "tokens",
      test: (t) => /\btoken/.test(t) && /\bcreate/.test(t),
      reason: "Geração de tokens",
      query: "(o:token o:create)",
    },
    {
      key: "lifegain",
      test: (t) => /gain .* life/.test(t) || /\blifelink\b/.test(t),
      reason: "Ganho de vida",
      query: "otag:lifegain",
    },
    {
      key: "draw",
      test: (t) => /draw .* card/.test(t),
      reason: "Compra de cartas",
      query: "otag:card-advantage",
    },
    {
      key: "graveyard",
      test: (t) => /graveyard/.test(t),
      reason: "Cemitério / Reanimator",
      query: "otag:reanimate",
    },
  ];

  // Subtipos a ignorar como "tribo" (muito genéricos ou não-criatura).
  const IGNORE_SUBTYPES = new Set(["token"]);

  // Extrai a lista de criaturas do deck (expandindo por quantidade não é
  // necessário para a análise; usamos cada carta uma vez, mas contamos cópias).
  function creatureEntries(entries) {
    return entries.filter((e) => /creature/i.test(e.card.type_line || ""));
  }

  function creatureCount(entries) {
    return creatureEntries(entries).reduce((s, e) => s + e.qty, 0);
  }

  // Subtipos de uma criatura (parte após o "—" na type_line).
  function subtypesOf(card) {
    const line = card.type_line || "";
    const idx = line.indexOf("—");
    if (idx === -1) return [];
    return line
      .slice(idx + 1)
      .trim()
      .split(/\s+/)
      .map((s) => s.toLowerCase())
      .filter((s) => s && !IGNORE_SUBTYPES.has(s));
  }

  function oracleTextOf(card) {
    let txt = card.oracle_text || "";
    if (card.card_faces) {
      for (const f of card.card_faces) txt += " " + (f.oracle_text || "");
    }
    return txt.toLowerCase();
  }

  // Cores (identidade de cor) a partir de uma lista de cartas.
  function colorLetters(cards) {
    const set = new Set();
    for (const c of cards) (c.color_identity || []).forEach((x) => set.add(x));
    return ["W", "U", "B", "R", "G"].filter((c) => set.has(c)).join("").toLowerCase();
  }

  // Coleções (sets) presentes numa lista de cartas → Map(code -> nome).
  function setCodesOf(cards) {
    const codes = new Map();
    for (const c of cards) {
      if (c.set) codes.set(c.set, c.set_name || c.set);
    }
    return codes;
  }

  /**
   * Analisa o deck e devolve os temas detectados, ordenados por força.
   * @param {object} opts
   *   - forceLetters: string WUBRG (minúsculo) p/ fixar as cores (ex.: identidade
   *     do comandante). Quando ausente, deriva das criaturas do deck.
   *   - requireCreatures: se false, não exige o mínimo de criaturas (fluxo com
   *     comandante, onde a cor e a estrutura já estão definidas).
   * @returns {{ok, reason?, letters, themes, creatureCount}}
   */
  function analyze(entries, opts = {}) {
    const nCreatures = creatureCount(entries);
    if (opts.requireCreatures !== false && nCreatures < MIN_CREATURES) {
      return {
        ok: false,
        reason: `Adicione pelo menos ${MIN_CREATURES} criaturas ao deck (atual: ${nCreatures}).`,
        creatureCount: nCreatures,
      };
    }

    const creatures = creatureEntries(entries).map((e) => e.card);

    // Cores: fixadas (identidade do comandante) ou derivadas das criaturas.
    // id<= garante que nenhuma sugestão gaste mana fora dessas cores.
    const letters = opts.forceLetters != null ? opts.forceLetters : colorLetters(creatures);
    const colorScope = letters ? `id<=${letters}` : "id=c";

    // Coleção(ões) das criaturas → restringe as sugestões ao(s) mesmo(s) set(s).
    const setMap = setCodesOf(creatures);
    const setCodes = [...setMap.keys()];
    const setScope = setCodes.length
      ? `(${setCodes.map((s) => `set:${s}`).join(" or ")})`
      : "";

    // Escopo aplicado a TODA sugestão: cor + coleção.
    const scope = [colorScope, setScope].filter(Boolean).join(" ");

    // --- Tribos ---
    const tribeCount = new Map();
    for (const c of creatures) {
      for (const st of subtypesOf(c)) {
        tribeCount.set(st, (tribeCount.get(st) || 0) + 1);
      }
    }

    const themes = [];

    // Tribo dominante (aparece em >= 3 criaturas).
    const topTribe = [...tribeCount.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topTribe && topTribe[1] >= 3) {
      const [tribe, n] = topTribe;
      const Tribe = tribe.charAt(0).toUpperCase() + tribe.slice(1);
      themes.push({
        strength: 100 + n, // tribo pesa mais que mecânicas
        reason: `Tribo ${Tribe} (${n} criaturas)`,
        // Cartas que se importam com a tribo (lords/payoffs) + mais criaturas dela.
        query: `(t:${tribe} or o:"${tribe}") ${scope}`,
      });
    }

    // --- Mecânicas (contagem de criaturas cujo texto bate o tema) ---
    for (const theme of MECHANIC_THEMES) {
      let hits = 0;
      for (const c of creatures) {
        if (theme.test(oracleTextOf(c))) hits++;
      }
      if (hits >= 3) {
        themes.push({
          strength: hits,
          reason: `${theme.reason} (${hits} criaturas)`,
          query: `${theme.query} ${scope}`,
        });
      }
    }

    // Ordena por força e corta nos 3 temas mais relevantes.
    themes.sort((a, b) => b.strength - a.strength);
    const top = themes.slice(0, 3);

    // Fallback: staples dentro da cor + coleção, p/ sempre haver sugestões.
    top.push({
      strength: 0,
      reason: letters ? `Staples de ${letters.toUpperCase()}` : "Staples incolores",
      query: scope,
      isFallback: true,
    });

    return {
      ok: true,
      letters,
      themes: top,
      creatureCount: nCreatures,
      collections: [...setMap.values()],
      collectionCodes: setCodes,
    };
  }

  // analyze() alimenta o autocomplete (js/autocomplete.js): dele saem as cores,
  // a(s) coleção(ões) e os temas de sinergia usados para completar o deck.
  window.Suggest = { analyze, creatureCount, MIN_CREATURES };
})();
