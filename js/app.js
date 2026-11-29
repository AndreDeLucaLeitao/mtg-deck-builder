/*
 * app.js — orquestra busca, galeria, filtros, deck e montagem. Ponto de entrada.
 */
(function () {
  "use strict";

  const form = document.getElementById("search-form");
  const input = document.getElementById("search-input");
  const resetBtn = document.getElementById("reset-search");
  const loadMore = document.getElementById("load-more");
  const deckNameInput = document.getElementById("deck-name");
  const exportBtn = document.getElementById("export-deck");
  const copyBtn = document.getElementById("copy-deck");
  const clearBtn = document.getElementById("clear-deck");
  const suggestBtn = document.getElementById("suggest-cards");
  const suggestModal = document.getElementById("suggest-modal");
  const suggestBody = document.getElementById("suggest-body");
  const suggestSub = document.getElementById("suggest-sub");
  const openStatsBtn = document.getElementById("open-stats");
  const statsModal = document.getElementById("stats-modal");
  const statsBody = document.getElementById("stats-body");
  const openBuildBtn = document.getElementById("open-build");
  const exitBuildBtn = document.getElementById("exit-build");
  const buildModal = document.getElementById("build-modal");
  const commanderForm = document.getElementById("commander-form");
  const commanderInput = document.getElementById("commander-input");
  const commanderResults = document.getElementById("commander-results");
  const structurePicker = document.getElementById("structure-picker");
  const filterBar = document.getElementById("filter-bar");

  const DEFAULT_QUERY = "is:commander"; // landing: comandantes populares

  // Estado da busca atual (para paginação e "montar deck").
  const searchState = {
    query: "",
    page: 1,
    hasMore: false,
    loading: false,
    order: "name",
    exclude: null,      // Set de ids a remover dos resultados (ex: já no deck)
    lastCards: [],      // cartas acumuladas da busca atual (ordem exibida)
    landing: false,     // true = tela inicial (is:commander); filtro de tipo a substitui
    dir: "asc",         // sentido da ordenação (vem do seletor de filtros)
  };

  // --- Busca ---------------------------------------------------------------

  // Monta a query que vai ao Scryfall a partir da query base + filtro de tipos +
  // modo atual (consulta ou montar deck).
  //  - Consulta/landing: "is:commander" populares; se há filtro de tipo, ele
  //    SUBSTITUI o is:commander (busca todas as cartas do tipo no formato).
  //  - Montar deck: sempre restringe à identidade de cor do comandante (id<=…),
  //    tanto na busca inicial quanto na paginação.
  function buildQuery(baseQuery) {
    const clause = Filters.clause();
    const inBuild = Build.isActive();
    const parts = [];

    if (searchState.landing) {
      if (!inBuild && !clause) parts.push(DEFAULT_QUERY);
    } else if (baseQuery) {
      parts.push(baseQuery);
    }
    if (clause) parts.push(clause);

    if (inBuild) {
      const letters = Build.identityLetters().join("").toLowerCase();
      parts.push(letters ? `id<=${letters}` : "id=c");
    }
    return parts.join(" ").trim();
  }

  // Busca "inicial" do modo atual (sem termo digitado), ordenada por popularidade.
  function landingSearch() {
    if (Build.isActive()) runSearch("", { landing: true });
    else runSearch(DEFAULT_QUERY, { landing: true });
  }

  // Reordena as cartas pela popularidade com o comandante: as que o EDHREC
  // conhece sobem (mais jogadas primeiro); as demais mantêm a ordem original.
  function sortByCommanderPop(cards, popMap) {
    return cards
      .map((c, i) => {
        const p = popMap.get(EDHREC.norm(c.name));
        return { c, i, num: p ? p.num : -1 };
      })
      .sort((a, b) => b.num - a.num || a.i - b.i)
      .map((x) => x.c);
  }

  async function runSearch(query, opts = {}) {
    if (searchState.loading) return;
    const append = !!opts.append;
    searchState.loading = true;
    UI.setStatus("Buscando…");
    loadMore.hidden = true;

    let statusHint = "";
    try {
      if (!append) {
        searchState.query = query;
        // Ordenação é controlada pelo seletor da barra de filtros.
        searchState.order = Filters.order();
        searchState.dir = Filters.dir();
        searchState.exclude = opts.exclude || null;
        searchState.landing = !!opts.landing;
        searchState.lastCards = [];
        UI.clearGrid();
        // "Popularidade com o comandante": carrega o mapa do EDHREC uma vez e
        // reordena a galeria no cliente (o Scryfall não sabe isso).
        const wantCmdPop = searchState.order === "cmd-pop" && Build.commander();
        searchState.popMap = wantCmdPop ? await EDHREC.popularity(Build.commander()) : null;
        UI.setPopularity(searchState.popMap);
        if (searchState.order === "cmd-pop" && !Build.commander()) {
          statusHint = "Escolha um comandante (Montar deck) para ordenar por popularidade com ele.";
        } else if (wantCmdPop && searchState.popMap.size === 0) {
          statusHint = "Sem dados do EDHREC para este comandante — usando popularidade global.";
        }
      }
      const page = append ? searchState.page : 1;

      const { cards, totalCards, hasMore, nextPage } = await Scryfall.search(buildQuery(searchState.query), {
        page,
        // cmd-pop não é uma ordenação do Scryfall: busca por popularidade global
        // e reordenamos abaixo pelos dados do comandante.
        order: searchState.order === "cmd-pop" ? "edhrec" : searchState.order,
        dir: searchState.dir,
      });

      // Remove cartas já presentes no deck (usado nas sugestões).
      const filtered = searchState.exclude
        ? cards.filter((c) => !searchState.exclude.has(c.id))
        : cards;

      searchState.lastCards.push(...filtered);
      // Com mapa de popularidade, reordena todo o acumulado (recomendadas no
      // topo por % de decks; o resto mantém a ordem global abaixo).
      if (searchState.popMap && searchState.popMap.size) {
        UI.renderCards(sortByCommanderPop(searchState.lastCards, searchState.popMap));
      } else {
        UI.appendCards(filtered);
      }

      searchState.page = nextPage || page;
      searchState.hasMore = hasMore;
      loadMore.hidden = !hasMore;

      if (totalCards === 0) {
        UI.setResultsCount("Nenhuma carta encontrada.");
      } else {
        const shown = document.getElementById("card-grid").childElementCount;
        UI.setResultsCount(`${shown} de ${totalCards.toLocaleString("pt-BR")}`);
      }
      UI.setStatus(statusHint);
    } catch (err) {
      UI.setStatus("Erro: " + err.message);
    } finally {
      searchState.loading = false;
    }
  }


  // --- Autocomplete do deck (boas práticas de EDH) -------------------------

  let autocompleting = false;

  // Contexto do autocomplete a partir da sessão de montagem: cores do comandante
  // (autoritativas), metas da estrutura e faltas por função. Assim o "Completar
  // deck" preenche exatamente as lacunas, dentro da cor certa, contando o
  // comandante como a 100ª carta.
  function autocompleteContext() {
    if (!Build.isActive()) return {};
    const entries = Deck.entries();
    const prog = Build.progress(entries); // { role: { have, target } }
    const remaining = {};
    for (const r of Roles.ROLES) remaining[r] = Math.max(0, prog[r].target - prog[r].have);
    return {
      forceLetters: Build.identityLetters().join("").toLowerCase(),
      requireCreatures: false,
      targets: Build.state.targets,
      remaining,
      commander: Build.commander(),
    };
  }

  async function runAutocomplete() {
    if (autocompleting) return;
    const entries = Deck.entries();
    const ctx = autocompleteContext();

    // Fora do modo montar deck (sem comandante), ainda exige o núcleo de
    // criaturas, que é o sinal de sinergia do caminho legado.
    if (!Build.isActive()) {
      const nCreatures = Suggest.creatureCount(entries);
      if (nCreatures < Suggest.MIN_CREATURES) {
        openSuggestModal();
        suggestSub.textContent =
          `Adicione pelo menos ${Suggest.MIN_CREATURES} criaturas antes de completar ` +
          `o deck (atual: ${nCreatures}). Elas são a base da análise de sinergia.`;
        suggestBody.innerHTML = "";
        return;
      }
    }

    autocompleting = true;
    openSuggestModal();
    suggestBody.innerHTML = "";

    try {
      // Heurística local (via Scryfall): analisa as criaturas e completa o deck
      // pelas cartas mais jogadas (EDHREC) em cada função do template.
      suggestSub.textContent = "Montando pela heurística (Scryfall)…";
      suggestBody.innerHTML = '<div class="report-empty">Analisando e buscando cartas… ⏳</div>';
      const result = await AutoDeck.build(entries, ctx);

      if (!result.ok) {
        suggestSub.textContent = result.reason || "Não foi possível completar o deck.";
        suggestBody.innerHTML = "";
        return;
      }

      if (result.alreadyFull) {
        suggestSub.textContent = `Seu deck já tem ${result.totalAfter} cartas.`;
        suggestBody.innerHTML = "";
        return;
      }

      // Aplica o plano ao deck.
      for (const item of result.plan) {
        Deck.add(item.card, item.qty || 1);
        UI.refreshCardBadge(item.card.id);
      }
      UI.renderDeck();

      renderReport(result);
    } catch (err) {
      suggestSub.textContent = "Erro ao completar o deck: " + err.message;
      suggestBody.innerHTML = "";
    } finally {
      autocompleting = false;
    }
  }

  function renderReport(result) {
    const a = result.analysis;
    const cols = (a && a.collections) || [];
    const base = [];
    if (a && a.letters) base.push(`cores ${a.letters.toUpperCase()}`);
    if (cols.length) base.push(`coleção priorizada: ${cols.join(", ")}`);
    suggestSub.textContent =
      `Deck agora com ${result.totalAfter} cartas. ` +
      (base.length ? `(${base.join(" · ")})` : "");

    const added = result.plan.reduce((s, i) => s + (i.qty || 1), 0);
    suggestBody.innerHTML = "";

    const intro = document.createElement("p");
    intro.className = "report-intro";
    intro.textContent = `Adicionadas ${added} cartas:`;
    suggestBody.appendChild(intro);

    const ul = document.createElement("ul");
    ul.className = "report-list";
    for (const row of result.summary) {
      const li = document.createElement("li");
      li.innerHTML = `<span class="report-count">+${row.count}</span> ${row.role}`;
      ul.appendChild(li);
    }
    suggestBody.appendChild(ul);

    const note = document.createElement("p");
    note.className = "report-note";
    note.textContent =
      "Cartas escolhidas pelas mais jogadas (EDHREC) em cada função, " +
      "respeitando singleton e a identidade de cor do deck.";
    suggestBody.appendChild(note);
  }

  function openSuggestModal() { suggestModal.hidden = false; }
  function closeSuggestModal() { suggestModal.hidden = true; }

  // --- Análise do deck (curva de mana, cores, tipos, validação) ------------

  function openStats() {
    renderStats();
    statsModal.hidden = false;
  }
  function closeStats() { statsModal.hidden = true; }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderStats() {
    const entries = Deck.entries();
    statsBody.innerHTML = "";

    if (Stats.total(entries) === 0) {
      statsBody.appendChild(el("div", "report-empty", "Deck vazio — adicione cartas para ver a análise."));
      return;
    }

    // 1) Validação / regras
    statsBody.appendChild(sectionTitle("Validação"));
    const ul = el("ul", "checklist");
    const ICON = { ok: "✓", warn: "⚠", info: "ℹ" };
    for (const c of Stats.validate(entries)) {
      const li = el("li", "check");
      li.appendChild(el("span", "check-icon st-" + c.status, ICON[c.status]));
      li.appendChild(el("span", "lbl", c.label));
      li.appendChild(el("span", "det", c.detail));
      ul.appendChild(li);
    }
    statsBody.appendChild(ul);

    // 2) Curva de mana (série única → hue único)
    const avg = Stats.averageCmc(entries);
    statsBody.appendChild(sectionTitle(`Curva de mana`, `custo médio ${avg.toFixed(2)} · exclui terrenos`));
    statsBody.appendChild(manaCurveEl(Stats.manaCurve(entries)));

    // 3) Cores (categórico semântico, sempre com rótulo)
    statsBody.appendChild(sectionTitle("Cores"));
    const colors = Stats.colorBreakdown(entries);
    const maxColor = Math.max(1, ...colors.map((c) => c.count));
    for (const c of colors) {
      statsBody.appendChild(hbarEl(c.label, c.count, maxColor, c.hex));
    }

    // 4) Tipos (série única → hue único dourado)
    statsBody.appendChild(sectionTitle("Tipos"));
    const types = Stats.typeBreakdown(entries);
    const maxType = Math.max(1, ...types.map((t) => t.count));
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    for (const t of types) {
      statsBody.appendChild(hbarEl(t.label, t.count, maxType, accent));
    }
  }

  function sectionTitle(title, sub) {
    const wrap = el("div", "stats-section-head");
    wrap.appendChild(el("h3", null, title));
    if (sub) wrap.appendChild(el("span", "stats-sub", sub));
    return wrap;
  }

  // Gráfico de barras verticais da curva de mana.
  function manaCurveEl(curve) {
    const max = Math.max(1, ...curve.map((b) => b.count));
    const chart = el("div", "manacurve");
    for (const b of curve) {
      const col = el("div", "mc-col");
      col.title = `CMC ${b.label}: ${b.count} carta${b.count === 1 ? "" : "s"}`;

      const track = el("div", "mc-track");
      track.appendChild(el("span", "mc-count", String(b.count)));
      const bar = el("div", "mc-bar");
      bar.style.height = Math.round((b.count / max) * 118) + "px";
      track.appendChild(bar);

      col.appendChild(track);
      col.appendChild(el("span", "mc-label", b.label));
      chart.appendChild(col);
    }
    return chart;
  }

  // Barra horizontal rotulada (cores e tipos).
  function hbarEl(label, count, max, fillColor) {
    const row = el("div", "hbar-row");
    row.title = `${label}: ${count}`;
    const sw = el("span", "hbar-swatch");
    sw.style.background = fillColor;
    row.appendChild(sw);
    row.appendChild(el("span", "hbar-label", label));
    const track = el("div", "hbar-track");
    const fill = el("div", "hbar-fill");
    fill.style.width = Math.round((count / max) * 100) + "%";
    fill.style.background = fillColor;
    track.appendChild(fill);
    row.appendChild(track);
    row.appendChild(el("span", "hbar-count", String(count)));
    return row;
  }

  // --- Modo (consulta / montar deck) ---------------------------------------

  function setMode(mode) {
    const build = mode === "build";
    document.body.classList.toggle("mode-build", build);
    document.body.classList.toggle("mode-consulta", !build);
    UI.setAddEnabled(build);
    UI.renderDeck();
  }

  // --- Wizard de montar deck -----------------------------------------------

  function openBuild() {
    showBuildStep("mode");
    commanderInput.value = "";
    resetCommanderColors();
    buildModal.hidden = false;
  }

  // Zera a combinação de cores e mostra a dica inicial.
  function resetCommanderColors() {
    selectedId = "";
    renderComboPicker();
    commanderResults.innerHTML =
      '<div class="report-empty">Escolha uma combinação de cores acima para ver os comandantes.</div>';
  }
  function closeBuild() { buildModal.hidden = true; }

  function showBuildStep(name) {
    buildModal.querySelectorAll(".build-step").forEach((s) => {
      s.hidden = s.dataset.step !== name;
    });
  }

  // Passo 1 → 2: escolhe o modo e vai para a seleção de comandante.
  buildModal.querySelectorAll(".build-mode-card").forEach((card) => {
    card.addEventListener("click", () => {
      Build.start(card.dataset.mode);
      showBuildStep("commander");
      commanderInput.focus();
    });
  });

  // Passo 2: combinação de cores (nomeadas) + busca de comandantes.
  const commanderColors = document.getElementById("commander-colors");
  let selectedId = ""; // identidade escolhida: "wur", "c", "" (nenhuma)

  // Todas as combinações de identidade de cor, agrupadas, com os nomes de EDH.
  const COLOR_COMBOS = [
    { group: "Uma cor", items: [
      ["w", "Mono-Branco"], ["u", "Mono-Azul"], ["b", "Mono-Preto"],
      ["r", "Mono-Vermelho"], ["g", "Mono-Verde"],
    ]},
    { group: "Duas cores · Guildas", items: [
      ["wu", "Azorius"], ["wb", "Orzhov"], ["wr", "Boros"], ["wg", "Selesnya"],
      ["ub", "Dimir"], ["ur", "Izzet"], ["ug", "Simic"],
      ["br", "Rakdos"], ["bg", "Golgari"], ["rg", "Gruul"],
    ]},
    { group: "Três cores · Fragmentos e Cunhas", items: [
      ["wub", "Esper"], ["wur", "Jeskai"], ["wug", "Bant"],
      ["wbr", "Mardu"], ["wbg", "Abzan"], ["wrg", "Naya"],
      ["ubr", "Grixis"], ["ubg", "Sultai"], ["urg", "Temur"], ["brg", "Jund"],
    ]},
    { group: "Quatro cores", items: [
      ["wubr", "Yore-Tiller · sem verde"], ["wubg", "Witch-Maw · sem vermelho"],
      ["wurg", "Ink-Treader · sem preto"], ["wbrg", "Dune-Brood · sem azul"],
      ["ubrg", "Glint-Eye · sem branco"],
    ]},
    { group: "Cinco cores", items: [["wubrg", "WUBRG · cinco cores"]] },
    { group: "Incolor", items: [["c", "Incolor"]] },
  ];

  // Pontinhos coloridos de mana para uma identidade.
  function manaPips(id) {
    const letters = id === "c" ? ["c"] : id.split("");
    return letters
      .map((c) => `<span class="pip" style="--pc: var(--mana-${c})"></span>`)
      .join("");
  }

  function renderComboPicker() {
    commanderColors.innerHTML = "";
    for (const { group, items } of COLOR_COMBOS) {
      const g = document.createElement("div");
      g.className = "combo-group";
      g.innerHTML = `<span class="combo-group-title">${group}</span>`;
      const row = document.createElement("div");
      row.className = "combo-row";
      for (const [id, name] of items) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "combo-pill";
        btn.dataset.id = id;
        btn.innerHTML = `<span class="combo-pips">${manaPips(id)}</span>` +
          `<span class="combo-name">${name}</span>`;
        row.appendChild(btn);
      }
      g.appendChild(row);
      commanderColors.appendChild(g);
    }
  }

  // Monta a query de comandantes: identidade EXATA escolhida + filtro por nome.
  function commanderQuery() {
    const term = commanderInput.value.trim();
    const idClause = selectedId ? `id=${selectedId}` : "";
    return ["is:commander", idClause, term].filter(Boolean).join(" ").trim();
  }

  async function runCommanderSearch() {
    // Sem combinação nem termo: nada a buscar ainda — oriente o usuário.
    if (!selectedId && !commanderInput.value.trim()) {
      commanderResults.innerHTML =
        '<div class="report-empty">Escolha uma combinação de cores acima para ver os comandantes.</div>';
      return;
    }
    commanderResults.innerHTML = '<div class="report-empty">Buscando…</div>';
    try {
      const { cards } = await Scryfall.search(commanderQuery(), { order: "edhrec" });
      renderCommanderResults(cards);
    } catch (err) {
      commanderResults.innerHTML = `<div class="report-empty">Erro: ${err.message}</div>`;
    }
  }

  commanderColors.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".combo-pill");
    if (!btn) return;
    // Alterna a combinação (clicar de novo na mesma desmarca).
    selectedId = selectedId === btn.dataset.id ? "" : btn.dataset.id;
    commanderColors.querySelectorAll(".combo-pill").forEach((p) => {
      p.classList.toggle("on", p.dataset.id === selectedId);
    });
    runCommanderSearch();
  });

  commanderForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    runCommanderSearch();
  });

  function renderCommanderResults(cards) {
    commanderResults.innerHTML = "";
    if (!cards.length) {
      commanderResults.innerHTML = '<div class="report-empty">Nenhum comandante encontrado.</div>';
      return;
    }
    for (const card of cards.slice(0, 20)) {
      const btn = document.createElement("button");
      btn.className = "commander-opt";
      const img = Scryfall.imageOf(card, "normal");
      if (img) {
        const im = document.createElement("img");
        im.loading = "lazy";
        im.src = img;
        im.alt = card.name;
        btn.appendChild(im);
      }
      const name = document.createElement("span");
      name.className = "co-name";
      const id = (card.color_identity || []).join("") || "C";
      name.textContent = `${card.name} · ${id}`;
      btn.appendChild(name);
      btn.addEventListener("click", () => selectCommander(card));
      // Preview ampliado ao passar o mouse (como na galeria).
      btn.addEventListener("mousemove", (ev) => UI.showPreview(card, ev));
      btn.addEventListener("mouseleave", UI.hidePreview);
      commanderResults.appendChild(btn);
    }
  }

  // Passo 2 → 3: fixa o comandante e vai para a estrutura.
  function selectCommander(card) {
    Build.setCommander(card);
    showBuildStep("structure");
    renderStructurePicker();
  }

  // Passo 3: Simplificada = templates; Avançada = contagens próprias.
  function renderStructurePicker() {
    structurePicker.innerHTML = "";
    if (Build.state.mode === "simple") renderTemplatePicker();
    else renderAdvancedPicker();
  }

  function targetsSum(t) {
    return Roles.ROLES.reduce((s, r) => s + (Number(t[r]) || 0), 0);
  }

  function renderTemplatePicker() {
    const sub = document.createElement("p");
    sub.className = "modal-sub";
    sub.innerHTML = `Comandante: <strong>${Build.commander().name}</strong>. ` +
      `Escolha uma estrutura — você monta o deck preenchendo as metas de cada função.`;
    structurePicker.appendChild(sub);

    for (const tpl of window.DECK_TEMPLATES) {
      const btn = document.createElement("button");
      btn.className = "template-card";
      const breakdown = Roles.ROLES
        .map((r) => `${Roles.LABELS[r]} ${tpl.targets[r]}`)
        .join(" · ");
      btn.innerHTML =
        `<span class="tpl-title">${tpl.label}</span>` +
        `<span class="tpl-hint">${tpl.hint}</span>` +
        `<span class="tpl-breakdown">${breakdown}</span>`;
      btn.addEventListener("click", () => {
        Build.setTargets(tpl.targets);
        enterBuild();
      });
      structurePicker.appendChild(btn);
    }
  }

  function renderAdvancedPicker() {
    const sub = document.createElement("p");
    sub.className = "modal-sub";
    sub.innerHTML = `Comandante: <strong>${Build.commander().name}</strong>. ` +
      `Defina quantas cartas de cada função (o comandante conta como +1, então o ideal é somar 99).`;
    structurePicker.appendChild(sub);

    const base = window.DECK_TEMPLATES[0].targets; // Balanceado como ponto de partida
    const form = document.createElement("div");
    form.className = "advanced-form";
    const inputs = {};
    for (const r of Roles.ROLES) {
      const row = document.createElement("label");
      row.className = "adv-row";
      row.textContent = Roles.LABELS[r];
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = "0";
      inp.value = String(base[r]);
      inp.addEventListener("input", updateSum);
      inputs[r] = inp;
      row.appendChild(inp);
      form.appendChild(row);
    }
    structurePicker.appendChild(form);

    const sumEl = document.createElement("div");
    sumEl.className = "adv-sum";
    structurePicker.appendChild(sumEl);

    const go = document.createElement("button");
    go.className = "primary adv-go";
    go.textContent = "Começar a montar";
    go.addEventListener("click", () => {
      const targets = {};
      for (const r of Roles.ROLES) targets[r] = Math.max(0, Number(inputs[r].value) || 0);
      Build.setTargets(targets);
      enterBuild();
    });
    structurePicker.appendChild(go);

    function updateSum() {
      const targets = {};
      for (const r of Roles.ROLES) targets[r] = Number(inputs[r].value) || 0;
      const total = targetsSum(targets);
      sumEl.textContent = `Soma: ${total} / 99 (deck de 100 com o comandante)`;
      sumEl.classList.toggle("ok", total === 99);
    }
    updateSum();
  }

  // Fecha o wizard e entra no modo montar deck.
  function enterBuild() {
    closeBuild();
    input.value = "";
    setMode("build");
    landingSearch();
  }

  // --- Eventos -------------------------------------------------------------

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    runSearch(q, {});
  });

  resetBtn.addEventListener("click", () => {
    input.value = "";
    landingSearch();
    input.focus();
  });

  loadMore.addEventListener("click", () => {
    if (searchState.hasMore) runSearch(searchState.query, { append: true });
  });

  UI.setOnAdd((card) => {
    if (Build.isActive()) {
      // Regras de Commander: identidade de cor + singleton (exceto básicos).
      if (!Build.isInIdentity(card)) {
        UI.setStatus(`"${card.name}" está fora da identidade de cor do comandante.`);
        return;
      }
      const type = (card.type_line || "").toLowerCase();
      const isBasicLand = type.includes("basic") && type.includes("land");
      if (!isBasicLand && Deck.qtyOf(card.id) >= 1) {
        UI.setStatus(`Singleton: só 1 cópia de "${card.name}" é permitida.`);
        return;
      }
    }
    Deck.add(card, 1);
    UI.renderDeck();
    UI.refreshCardBadge(card.id);
  });

  // Ao mudar qualquer filtro, refaz a busca atual desde a página 1 já restrita
  // (a paginação passa a trazer só o que casa com os filtros).
  function onFiltersChange() {
    runSearch(searchState.query, {
      exclude: searchState.exclude,
      landing: searchState.landing,
    });
  }

  suggestBtn.addEventListener("click", runAutocomplete);

  openBuildBtn.addEventListener("click", openBuild);
  buildModal.addEventListener("click", (ev) => {
    if (ev.target.hasAttribute("data-close")) closeBuild();
  });
  exitBuildBtn.addEventListener("click", () => {
    Build.reset();
    input.value = "";
    setMode("consulta");
    landingSearch();
  });
  suggestModal.addEventListener("click", (ev) => {
    if (ev.target.hasAttribute("data-close")) closeSuggestModal();
  });
  openStatsBtn.addEventListener("click", openStats);
  statsModal.addEventListener("click", (ev) => {
    if (ev.target.hasAttribute("data-close")) closeStats();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    if (!buildModal.hidden) closeBuild();
    if (!suggestModal.hidden) closeSuggestModal();
    if (!statsModal.hidden) closeStats();
  });

  deckNameInput.addEventListener("input", () => Deck.setName(deckNameInput.value));

  // Monta a lista do deck: 1ª linha é o comandante, linha em branco, demais cartas.
  // Só quantidade + nome, sem comentários.
  function deckText() {
    const cmd = Build.commander();
    const body = Deck.toText();
    if (cmd) return `1 ${cmd.name}\n\n${body}`;
    return body;
  }

  copyBtn.addEventListener("click", async () => {
    if (Deck.totalCards() === 0 && !Build.commander()) {
      UI.setStatus("Deck vazio — nada para copiar.");
      return;
    }
    try {
      await navigator.clipboard.writeText(deckText());
      UI.setStatus("Lista do deck copiada para a área de transferência.");
    } catch (err) {
      UI.setStatus("Não foi possível copiar: " + err.message);
    }
  });

  exportBtn.addEventListener("click", () => {
    const blob = new Blob([deckText()], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${Deck.getName().replace(/[^\w\-]+/g, "_") || "deck"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  clearBtn.addEventListener("click", () => {
    if (Deck.totalCards() === 0) return;
    if (confirm("Limpar todas as cartas do deck?")) {
      Deck.clear();
      UI.renderDeck();
      document.querySelectorAll("#card-grid .card").forEach((el) =>
        UI.refreshCardBadge(el.dataset.id)
      );
    }
  });

  // --- Inicialização -------------------------------------------------------

  Deck.load();
  deckNameInput.value = Deck.getName();
  setMode("consulta");
  Filters.renderBar(filterBar, onFiltersChange);
  landingSearch();
})();
