/*
 * ui.js — renderização da galeria de cartas e do painel de deck.
 * Exposto como `window.UI`. Depende de window.Scryfall e window.Deck.
 */
(function () {
  "use strict";

  const grid = document.getElementById("card-grid");
  const deckList = document.getElementById("deck-list");
  const deckCount = document.getElementById("deck-count");
  const status = document.getElementById("status");
  const resultsCount = document.getElementById("results-count");
  const preview = document.getElementById("card-preview");
  const previewImg = document.getElementById("card-preview-img");

  const deckStructure = document.getElementById("deck-structure");

  let onAdd = () => {};
  // Em modo consulta, clicar numa carta NÃO adiciona (só mostra preview).
  let addEnabled = false;
  // Mapa de popularidade por comandante (EDHREC); ativo só nessa ordenação.
  let popMap = null;

  function setPopularity(map) {
    popMap = map && map.size ? map : null;
  }

  function setAddEnabled(on) {
    addEnabled = !!on;
    grid.querySelectorAll(".card").forEach((el) => {
      const btn = el.querySelector(".add-btn");
      if (btn) btn.hidden = !addEnabled;
      el.classList.toggle("no-add", !addEnabled);
      // O selo ×N só existe enquanto se monta o deck; some no modo consulta.
      const badge = el.querySelector(".qty-badge");
      if (badge) badge.hidden = !addEnabled || Deck.qtyOf(el.dataset.id) === 0;
    });
  }

  function setStatus(text) {
    status.textContent = text || "";
  }

  function setResultsCount(text) {
    resultsCount.textContent = text || "";
  }

  // --- Galeria -------------------------------------------------------------

  function clearGrid() {
    grid.innerHTML = "";
  }

  function appendCards(cards) {
    const frag = document.createDocumentFragment();
    for (const card of cards) frag.appendChild(cardEl(card));
    grid.appendChild(frag);
  }

  // Substitui toda a galeria (usado quando a ordenação é client-side).
  function renderCards(cards) {
    clearGrid();
    appendCards(cards);
  }

  function cardEl(card) {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.id = card.id;

    const img = Scryfall.imageOf(card, "normal");
    if (img) {
      const image = document.createElement("img");
      image.loading = "lazy";
      image.alt = card.name;
      image.src = img;
      el.appendChild(image);
    } else {
      const ph = document.createElement("div");
      ph.className = "loading-ph";
      ph.textContent = card.name;
      el.appendChild(ph);
    }

    const qty = Deck.qtyOf(card.id);
    const badge = document.createElement("span");
    badge.className = "qty-badge";
    badge.textContent = "×" + qty;
    badge.hidden = !addEnabled || qty === 0;
    el.appendChild(badge);

    // Selo de popularidade com o comandante (% de decks que jogam a carta).
    const pop = popMap && popMap.get(EDHREC.norm(card.name));
    if (pop) {
      const pb = document.createElement("span");
      pb.className = "pop-badge";
      pb.textContent = pop.pct + "%";
      pb.title = `${pop.pct}% dos decks deste comandante jogam esta carta`;
      el.appendChild(pb);
    }

    const addBtn = document.createElement("button");
    addBtn.className = "add-btn";
    addBtn.textContent = "+";
    addBtn.title = "Adicionar ao deck";
    addBtn.hidden = !addEnabled;
    addBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (addEnabled) onAdd(card);
    });
    el.appendChild(addBtn);
    if (!addEnabled) el.classList.add("no-add");

    // Clicar na carta também adiciona (só em modo montar deck).
    el.addEventListener("click", () => {
      if (addEnabled) onAdd(card);
    });

    // Preview ampliado ao passar o mouse.
    el.addEventListener("mousemove", (ev) => showPreview(card, ev));
    el.addEventListener("mouseleave", hidePreview);

    return el;
  }

  // Atualiza o selo de quantidade de uma carta visível na galeria.
  function refreshCardBadge(cardId) {
    const el = grid.querySelector(`.card[data-id="${CSS.escape(cardId)}"]`);
    if (!el) return;
    const badge = el.querySelector(".qty-badge");
    const qty = Deck.qtyOf(cardId);
    badge.textContent = "×" + qty;
    badge.hidden = !addEnabled || qty === 0;
  }

  // --- Preview -------------------------------------------------------------

  function showPreview(card, ev) {
    const src = Scryfall.imageOf(card, "normal");
    if (!src) return;
    if (previewImg.src !== src) previewImg.src = src;
    preview.hidden = false;

    const pad = 16;
    const w = 240;
    const h = w * 1.4;
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    if (x + w > window.innerWidth) x = ev.clientX - w - pad;
    if (y + h > window.innerHeight) y = window.innerHeight - h - pad;
    preview.style.left = x + "px";
    preview.style.top = Math.max(pad, y) + "px";
  }

  function hidePreview() {
    preview.hidden = true;
  }

  // --- Painel do deck ------------------------------------------------------

  const building = () => window.Build && Build.isActive();

  function renderDeck() {
    const entries = Deck.entries();
    deckCount.textContent = `${Deck.totalCards()} cartas`;

    renderStructure(entries);

    if (entries.length === 0) {
      deckList.innerHTML = building()
        ? '<div class="deck-empty">Busque cartas (já filtradas pela cor do comandante) e clique nelas para adicionar.</div>'
        : '<div class="deck-empty">Seu deck está vazio.<br/>Busque cartas e clique nelas para adicionar.</div>';
      return;
    }

    deckList.innerHTML = "";
    if (building()) renderDeckByRole(entries);
    else renderDeckByCategory(entries);
  }

  // Agrupamento por função (modo montar deck), com seletor de função por carta.
  function renderDeckByRole(entries) {
    const groups = new Map();
    for (const e of entries) {
      const r = Build.roleOf(e.card);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(e);
    }
    for (const role of Roles.DETAIL_ROLES) {
      const list = groups.get(role);
      if (!list) continue;
      list.sort((a, b) => a.card.name.localeCompare(b.card.name));
      const count = list.reduce((s, e) => s + e.qty, 0);
      const title = document.createElement("div");
      title.className = "deck-section-title";
      title.textContent = `${Roles.DETAIL_LABELS[role]} (${count})`;
      deckList.appendChild(title);
      for (const e of list) deckList.appendChild(deckRow(e, true));
    }
  }

  // Agrupamento por tipo (modo consulta / deck avulso).
  function renderDeckByCategory(entries) {
    const groups = new Map();
    for (const e of entries) {
      const cat = Deck.categoryOf(e.card);
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(e);
    }
    const order = [
      "Criaturas", "Planeswalkers", "Instantâneas", "Feitiços",
      "Artefatos", "Encantamentos", "Terrenos", "Outros",
    ];
    for (const cat of order) {
      const list = groups.get(cat);
      if (!list) continue;
      list.sort((a, b) => a.card.name.localeCompare(b.card.name));
      const count = list.reduce((s, e) => s + e.qty, 0);
      const title = document.createElement("div");
      title.className = "deck-section-title";
      title.textContent = `${cat} (${count})`;
      deckList.appendChild(title);
      for (const e of list) deckList.appendChild(deckRow(e, false));
    }
  }

  function deckRow(entry, withRole) {
    const { card, qty } = entry;
    const row = document.createElement("div");
    row.className = "deck-row";
    row.dataset.id = card.id;

    const q = document.createElement("span");
    q.className = "qty";
    q.textContent = qty + "×";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = card.name;

    const btns = document.createElement("div");
    btns.className = "row-btns";
    const minus = document.createElement("button");
    minus.textContent = "−";
    minus.title = "Remover uma";
    minus.addEventListener("click", () => {
      Deck.remove(card.id, 1);
      renderDeck();
      refreshCardBadge(card.id);
    });
    const plus = document.createElement("button");
    plus.textContent = "+";
    plus.title = "Adicionar uma";
    plus.addEventListener("click", () => {
      onAdd(card);
      renderDeck();
      refreshCardBadge(card.id);
    });
    btns.append(minus, plus);

    row.append(q, name, btns);

    // Seletor de função (só no builder): permite reclassificar a carta.
    if (withRole) {
      const sel = document.createElement("select");
      sel.className = "role-select";
      sel.title = "Classificação no deck";
      for (const r of Roles.DETAIL_ROLES) {
        const opt = document.createElement("option");
        opt.value = r;
        opt.textContent = Roles.DETAIL_LABELS[r];
        if (r === Build.roleOf(card)) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener("click", (ev) => ev.stopPropagation());
      sel.addEventListener("change", () => {
        Build.setOverride(card.id, sel.value);
        renderDeck();
      });
      row.appendChild(sel);
    }

    row.addEventListener("mousemove", (ev) => showPreview(card, ev));
    row.addEventListener("mouseleave", hidePreview);
    return row;
  }

  // Cabeçalho do comandante + barras de progresso por função (modo montar deck).
  function renderStructure(entries) {
    if (!building()) {
      deckStructure.innerHTML = "";
      deckStructure.hidden = true;
      return;
    }
    deckStructure.hidden = false;
    deckStructure.innerHTML = "";

    const cmd = Build.commander();
    if (cmd) {
      // Banner destacado do comandante: arte larga + nome/identidade sobrepostos.
      const banner = document.createElement("div");
      banner.className = "cmd-banner";

      const img = Scryfall.imageOf(cmd, "art_crop") || Scryfall.imageOf(cmd, "normal");
      if (img) {
        const im = document.createElement("img");
        im.className = "cmd-art";
        im.src = img;
        im.alt = cmd.name;
        banner.appendChild(im);
      }

      const info = document.createElement("div");
      info.className = "cmd-info";
      const id = (cmd.color_identity || []).join("") || "Incolor";
      info.innerHTML = `<span class="cmd-label">⚔️ Comandante</span>` +
        `<strong>${cmd.name}</strong><span class="cmd-id">Identidade: ${id}</span>`;
      banner.appendChild(info);

      // Preview da carta inteira ao passar o mouse (como na galeria).
      banner.addEventListener("mousemove", (ev) => showPreview(cmd, ev));
      banner.addEventListener("mouseleave", hidePreview);

      deckStructure.appendChild(banner);
    }

    // 100 = comandante (1) + 99. Progresso global.
    const total = Deck.totalCards() + (cmd ? 1 : 0);
    const totalRow = document.createElement("div");
    totalRow.className = "struct-total";
    totalRow.innerHTML = `<span>Total</span><strong>${total} / 100</strong>`;
    deckStructure.appendChild(totalRow);

    const prog = Build.progress(entries);
    for (const role of Roles.ROLES) {
      const p = prog[role];
      const row = document.createElement("div");
      row.className = "struct-row";
      const done = p.have >= p.target && p.target > 0;
      row.classList.toggle("done", done);
      row.classList.toggle("over", p.target > 0 && p.have > p.target);

      const label = document.createElement("span");
      label.className = "struct-label";
      label.textContent = Roles.LABELS[role];

      const track = document.createElement("div");
      track.className = "struct-track";
      const fill = document.createElement("div");
      fill.className = "struct-fill";
      const pct = p.target ? Math.min(100, Math.round((p.have / p.target) * 100)) : (p.have ? 100 : 0);
      fill.style.width = pct + "%";
      track.appendChild(fill);

      const nums = document.createElement("span");
      nums.className = "struct-nums";
      nums.textContent = `${p.have} / ${p.target}`;

      row.append(label, track, nums);
      deckStructure.appendChild(row);
    }
  }

  window.UI = {
    setStatus,
    setResultsCount,
    clearGrid,
    appendCards,
    renderCards,
    setPopularity,
    refreshCardBadge,
    renderDeck,
    setAddEnabled,
    setOnAdd: (fn) => { onAdd = fn; },
    showPreview,
    hidePreview,
  };
})();
