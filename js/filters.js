/*
 * filters.js — barra lateral de filtros da galeria.
 *
 * UX: fica na lateral esquerda aproveitando o espaço vertical.
 *   - Filtros com POUCAS opções (Tipo, Cor, Custo, Estratégia) ficam SEMPRE
 *     visíveis como "chips" clicáveis.
 *   - Filtros com MUITAS opções (Funções, Arquétipo, Coleções) ficam em seções
 *     recolhíveis que expandem para baixo ao clicar.
 *
 * Filtros, todos combináveis (AND entre categorias, OR dentro de cada uma):
 *   - Tipo de carta (multi): creature, instant, land, basic (terreno básico)…
 *   - Custo         (único): custo máximo de mana (cmc<=X) ou 7+ (cmc>=7)
 *   - Cor de mana   (multi): W U B R G C
 *   - Coleções      (multi): sets do Scryfall (lista buscável, sob demanda)
 *   - Funções       (multi): ramp, compra, remoção, board wipe… (via otag)
 *   - Estratégia    (multi): aggro, midrange, control, combo
 *   - Arquétipo     (multi): tokens, voltron, spellslinger, aristocrats…
 *   - Só comandantes (toggle): is:commander
 *
 * `clause()` devolve o fragmento de busca Scryfall combinando tudo que está ativo.
 * Exposto como window.Filters. Depende de window.Scryfall.
 */
window.Filters = (function () {
  "use strict";

  const state = {
    types: new Set(),
    colors: new Set(),
    sets: new Set(),       // códigos de set
    functions: new Set(),
    strategies: new Set(),
    archetypes: new Set(),
    maxCmc: null,          // número, "7+" ou null
    commandersOnly: false, // só cartas que podem ser comandante (is:commander)
    order: "edhrec",       // critério de ordenação (Scryfall order)
    dir: "asc",            // sentido: "asc" | "desc"
  };

  let onChange = () => {};
  let setsCache = null;     // lista de {code,name} do Scryfall
  let barEl = null;

  const TYPES = [
    { key: "creature", label: "Criatura" },
    { key: "planeswalker", label: "Planeswalker" },
    { key: "instant", label: "Instantânea" },
    { key: "sorcery", label: "Feitiço" },
    { key: "artifact", label: "Artefato" },
    { key: "enchantment", label: "Encantamento" },
    { key: "land", label: "Terreno" },
    { key: "basic", label: "Terreno básico" },
    { key: "battle", label: "Batalha" },
  ];

  const COLORS = [
    { key: "w", label: "⚪ Branco" },
    { key: "u", label: "🔵 Azul" },
    { key: "b", label: "⚫ Preto" },
    { key: "r", label: "🔴 Vermelho" },
    { key: "g", label: "🟢 Verde" },
    { key: "c", label: "◇ Incolor" },
  ];

  // Funções mapeadas para oracle tags do Scryfall (todas verificadas com resultados).
  const FUNCTIONS = [
    { key: "ramp", label: "Ramp (acelerar mana)", q: "otag:ramp" },
    { key: "mana-rock", label: "Pedra de mana", q: "otag:mana-rock" },
    { key: "draw", label: "Compra de cartas", q: "otag:card-advantage" },
    { key: "tutor", label: "Tutor (buscar carta)", q: "otag:tutor" },
    { key: "removal", label: "Remoção pontual", q: "otag:removal" },
    { key: "wipe", label: "Board wipe (remoção em massa)", q: "otag:board-wipe" },
    { key: "counterspell", label: "Contramágica", q: "otag:counterspell" },
    { key: "protection", label: "Proteção", q: "otag:protection" },
    { key: "recursion", label: "Recuperação (cemitério)", q: "otag:recursion" },
    { key: "reanimate", label: "Reanimação", q: "otag:reanimate" },
    { key: "sacrifice", label: "Sacrifício", q: "otag:sacrifice-outlet" },
    { key: "lifegain", label: "Ganho de vida", q: "otag:lifegain" },
    { key: "extra-turn", label: "Turno extra", q: "otag:extra-turn" },
  ];

  // Estratégia de jogo (heurística aproximada via Scryfall).
  const STRATEGIES = [
    { key: "aggro", label: "Aggro", q: "(t:creature pow>=2 cmc<=3)" },
    { key: "midrange", label: "Midrange", q: "(t:creature cmc>=3 cmc<=5 pow>=3)" },
    { key: "control", label: "Control", q: "(otag:counterspell or otag:removal or otag:card-advantage)" },
    { key: "combo", label: "Combo", q: "(otag:sacrifice-outlet or otag:magecraft or o:untap)" },
  ];

  // Arquétipos / temas de sinergia.
  const ARCHETYPES = [
    { key: "tokens", label: "Tokens", q: "(o:token o:create)" },
    { key: "spellslinger", label: "Spellslinger", q: "(t:instant or t:sorcery or otag:magecraft)" },
    { key: "voltron", label: "Voltron", q: "(t:equipment or t:aura)" },
    { key: "aristocrats", label: "Aristocrats", q: "otag:sacrifice-outlet" },
    { key: "counters", label: "+1/+1 Counters", q: "otag:counters-matter" },
    { key: "reanimator", label: "Reanimator", q: "otag:reanimate" },
    { key: "proliferate", label: "Proliferate", q: "o:proliferate" },
  ];

  const CMC_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

  // Critérios de ordenação (mapeiam direto para o order do Scryfall).
  const SORTS = [
    { key: "edhrec", label: "Popularidade (EDHREC)" },
    { key: "cmd-pop", label: "Popularidade com o comandante" },
    { key: "name", label: "Nome (A–Z)" },
    { key: "cmc", label: "Custo de mana" },
    { key: "power", label: "Poder" },
    { key: "toughness", label: "Resistência" },
    { key: "rarity", label: "Raridade" },
    { key: "color", label: "Cor" },
    { key: "released", label: "Lançamento" },
    { key: "usd", label: "Preço (USD)" },
  ];

  // --- Construção da cláusula de busca --------------------------------------

  function orClause(items) {
    if (items.length === 0) return "";
    return items.length === 1 ? items[0] : `(${items.join(" OR ")})`;
  }

  // OR das queries (.q) dos itens selecionados de uma categoria de opções.
  function qClause(selectedSet, options) {
    return orClause(
      [...selectedSet]
        .map((k) => (options.find((o) => o.key === k) || {}).q)
        .filter(Boolean)
    );
  }

  function clause() {
    const parts = [];
    parts.push(orClause([...state.types].map((t) => `type:${t}`)));
    // Cor da carta. Terrenos são incolores, então SÓ quando um filtro de terreno
    // está ativo também aceitamos "produz aquela cor" — assim terrenos verdes
    // aparecem ao filtrar Terreno+cor, sem inundar o resultado de terrenos
    // quando o usuário filtra apenas por cor.
    const landSel = state.types.has("land") || state.types.has("basic");
    parts.push(orClause([...state.colors].map((c) =>
      landSel ? `(color:${c} OR produces:${c})` : `color:${c}`
    )));
    parts.push(orClause([...state.sets].map((s) => `set:${s}`)));
    parts.push(qClause(state.functions, FUNCTIONS));
    parts.push(qClause(state.strategies, STRATEGIES));
    parts.push(qClause(state.archetypes, ARCHETYPES));
    if (state.maxCmc != null) {
      parts.push(state.maxCmc === "7+" ? "cmc>=7" : `cmc<=${state.maxCmc}`);
    }
    if (state.commandersOnly) parts.push("is:commander");
    return parts.filter(Boolean).join(" ");
  }

  function activeCount() {
    return state.types.size + state.colors.size + state.sets.size +
      state.functions.size + state.strategies.size + state.archetypes.size +
      (state.maxCmc != null ? 1 : 0) + (state.commandersOnly ? 1 : 0);
  }

  // --- Helpers de DOM --------------------------------------------------------

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Botão "chip" (pílula) liga/desliga.
  function chip(label, active, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (active ? " active" : "");
    b.textContent = label;
    b.addEventListener("click", (ev) => { ev.stopPropagation(); onClick(b); });
    return b;
  }

  // Preenche um container com chips multi-escolha (toggle em um Set).
  function multiChips(container, options, selectedSet, refreshBadge) {
    for (const opt of options) {
      container.appendChild(chip(opt.label, selectedSet.has(opt.key), (b) => {
        if (selectedSet.has(opt.key)) { selectedSet.delete(opt.key); b.classList.remove("active"); }
        else { selectedSet.add(opt.key); b.classList.add("active"); }
        refreshBadge();
        updateClearVisibility();
        onChange();
      }));
    }
  }

  // Linha de checkbox (usada nas seções recolhíveis com muitas opções).
  function checkRow(label, checked, cb) {
    const row = el("label", "filter-opt");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = checked;
    box.addEventListener("change", () => cb(box.checked));
    row.append(box, el("span", null, label));
    return row;
  }

  // --- Seções da barra -------------------------------------------------------

  // Cabeçalho de seção com título + badge de contagem.
  function sectionHead(title, collapsible) {
    const head = el(collapsible ? "button" : "div", "filter-sec-head");
    if (collapsible) head.type = "button";
    head.append(el("span", "filter-sec-title", title));
    const badge = el("span", "filter-sec-badge");
    head.appendChild(badge);
    if (collapsible) head.appendChild(el("span", "filter-caret", "▾"));
    const refreshBadge = (n) => {
      badge.textContent = n > 0 ? n : "";
      badge.classList.toggle("on", n > 0);
    };
    return { head, refreshBadge };
  }

  // Seção inline (sempre visível) com chips multi-escolha.
  function inlineChipSection(title, options, selectedSet) {
    const sec = el("div", "filter-section");
    const { head, refreshBadge } = sectionHead(title, false);
    const body = el("div", "filter-chips");
    const refresh = () => refreshBadge(selectedSet.size);
    multiChips(body, options, selectedSet, refresh);
    refresh();
    sec.append(head, body);
    return sec;
  }

  // Seção inline de custo máximo de mana (escolha única, em chips).
  function cmcSection() {
    const sec = el("div", "filter-section");
    const { head, refreshBadge } = sectionHead("Custo", false);
    const body = el("div", "filter-chips");
    const options = [{ value: null, label: "Qualquer" }]
      .concat(CMC_OPTIONS.map((n) => ({ value: n, label: `≤${n}` })))
      .concat([{ value: "7+", label: "7+" }]);
    const refresh = () => refreshBadge(state.maxCmc != null ? 1 : 0);
    const chips = [];
    for (const opt of options) {
      const c = chip(opt.label, state.maxCmc === opt.value, () => {
        state.maxCmc = opt.value;
        chips.forEach((ch, i) => ch.classList.toggle("active", options[i].value === state.maxCmc));
        refresh();
        updateClearVisibility();
        onChange();
      });
      chips.push(c);
      body.appendChild(c);
    }
    refresh();
    sec.append(head, body);
    return sec;
  }

  // Seção recolhível (muitas opções): expande para baixo ao clicar.
  // buildBody(body, refreshBadge) é chamado preguiçosamente na 1ª abertura.
  function collapsibleSection(title, countOf, buildBody) {
    const sec = el("div", "filter-section filter-collapsible");
    const { head, refreshBadge } = sectionHead(title, true);
    const body = el("div", "filter-sec-body");
    body.hidden = true;
    const refresh = () => refreshBadge(countOf());
    refresh();

    let built = false;
    head.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const open = body.hidden;
      body.hidden = !open;
      head.classList.toggle("open", open);
      if (open && !built) { built = true; buildBody(body, refresh); }
    });
    sec.append(head, body);
    return sec;
  }

  // Corpo "lista de checkboxes" para seções recolhíveis simples.
  function checkListBody(options, selectedSet) {
    return (body, refreshBadge) => {
      for (const opt of options) {
        body.appendChild(checkRow(opt.label, selectedSet.has(opt.key), (on) => {
          if (on) selectedSet.add(opt.key); else selectedSet.delete(opt.key);
          refreshBadge();
          updateClearVisibility();
          onChange();
        }));
      }
    };
  }

  // Corpo de coleções: lista buscável, carregada do Scryfall sob demanda.
  async function setsBody(body, refreshBadge) {
    body.innerHTML = '<div class="filter-loading">Carregando coleções…</div>';
    if (!setsCache) {
      try { setsCache = await Scryfall.sets(); }
      catch (e) { body.innerHTML = `<div class="filter-loading">Erro: ${e.message}</div>`; return; }
    }
    body.innerHTML = "";

    const search = document.createElement("input");
    search.type = "search";
    search.className = "filter-search";
    search.placeholder = "Buscar coleção…";
    body.appendChild(search);

    const list = el("div", "filter-list");
    body.appendChild(list);

    const draw = (term) => {
      list.innerHTML = "";
      const t = term.trim().toLowerCase();
      // Mostra selecionadas + resultados do filtro (limite para não travar).
      const matched = setsCache.filter((s) =>
        state.sets.has(s.code) ||
        (!t || s.name.toLowerCase().includes(t) || s.code.includes(t))
      ).slice(0, t ? 200 : 60);
      for (const s of matched) {
        list.appendChild(checkRow(`${s.name} (${s.code.toUpperCase()})`, state.sets.has(s.code), (on) => {
          if (on) state.sets.add(s.code); else state.sets.delete(s.code);
          refreshBadge();
          updateClearVisibility();
          onChange();
        }));
      }
      if (matched.length === 0) list.innerHTML = '<div class="filter-loading">Nada encontrado.</div>';
    };
    search.addEventListener("input", () => draw(search.value));
    draw("");
  }

  // Chip "largo" de alternância "Só comandantes".
  function commandersSection() {
    const sec = el("div", "filter-section");
    const c = chip("⚔️ Só comandantes", state.commandersOnly, () => {
      state.commandersOnly = !state.commandersOnly;
      c.classList.toggle("active", state.commandersOnly);
      updateClearVisibility();
      onChange();
    });
    c.classList.add("chip-wide");
    sec.appendChild(c);
    return sec;
  }

  // Seção de ordenação (select + sentido).
  function sortSection() {
    const sec = el("div", "filter-section");
    const { head } = sectionHead("Ordenar", false);
    const row = el("div", "filter-sort-row");

    const sel = document.createElement("select");
    sel.className = "filter-select";
    for (const s of SORTS) {
      const o = document.createElement("option");
      o.value = s.key;
      o.textContent = s.label;
      if (state.order === s.key) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener("change", () => { state.order = sel.value; onChange(); });

    const dir = document.createElement("button");
    dir.type = "button";
    dir.className = "chip filter-dir";
    const refreshDir = () => {
      dir.textContent = state.dir === "desc" ? "↓" : "↑";
      dir.title = state.dir === "desc" ? "Decrescente" : "Crescente";
    };
    refreshDir();
    dir.addEventListener("click", (ev) => {
      ev.stopPropagation();
      state.dir = state.dir === "desc" ? "asc" : "desc";
      refreshDir();
      onChange();
    });

    row.append(sel, dir);
    sec.append(head, row);
    return sec;
  }

  // --- Montagem da barra -----------------------------------------------------

  function renderBar(container, cb) {
    onChange = cb || onChange;
    barEl = container;
    barEl.innerHTML = "";

    const header = el("div", "filters-header");
    header.appendChild(el("span", "filters-title", "Filtros"));
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "filters-clear";
    clearBtn.textContent = "Limpar";
    clearBtn.addEventListener("click", () => reset());
    header.appendChild(clearBtn);
    barEl.appendChild(header);

    barEl.appendChild(commandersSection());

    // Poucas opções → sempre visíveis (chips).
    barEl.appendChild(inlineChipSection("Tipo de carta", TYPES, state.types));
    barEl.appendChild(inlineChipSection("Cor de mana", COLORS, state.colors));
    barEl.appendChild(cmcSection());
    barEl.appendChild(inlineChipSection("Estratégia", STRATEGIES, state.strategies));

    // Muitas opções → recolhíveis (expandem para baixo).
    barEl.appendChild(collapsibleSection("Funções", () => state.functions.size, checkListBody(FUNCTIONS, state.functions)));
    barEl.appendChild(collapsibleSection("Arquétipo", () => state.archetypes.size, checkListBody(ARCHETYPES, state.archetypes)));
    barEl.appendChild(collapsibleSection("Coleções", () => state.sets.size, setsBody));

    barEl.appendChild(sortSection());

    updateClearVisibility();
  }

  function updateClearVisibility() {
    const clearBtn = barEl && barEl.querySelector(".filters-clear");
    if (clearBtn) clearBtn.hidden = activeCount() === 0;
  }

  function reset() {
    state.types.clear();
    state.colors.clear();
    state.sets.clear();
    state.functions.clear();
    state.strategies.clear();
    state.archetypes.clear();
    state.maxCmc = null;
    state.commandersOnly = false;
    if (barEl) renderBar(barEl, onChange);
    onChange();
  }

  return {
    clause,
    renderBar,
    reset,
    state,
    order: () => state.order,
    dir: () => state.dir,
  };
})();
