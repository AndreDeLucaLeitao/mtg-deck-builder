/*
 * scryfall.js — camada de acesso à API do Scryfall.
 *
 * Boas práticas seguidas (https://scryfall.com/docs/api):
 *  - Espaçamento de ~100ms entre requisições (rate limit).
 *  - Cache em memória por URL para não repetir chamadas.
 *  - Uso da API de busca com paginação (não baixa o bulk inteiro ainda).
 *
 * Exposto globalmente como `window.Scryfall`.
 */
(function () {
  "use strict";

  const API = "https://api.scryfall.com";
  const MIN_DELAY_MS = 100;

  let lastRequest = 0;
  const cache = new Map();

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // Garante o espaçamento mínimo entre chamadas à API.
  async function throttle() {
    const now = Date.now();
    const wait = lastRequest + MIN_DELAY_MS - now;
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
  }

  async function getJSON(url) {
    if (cache.has(url)) return cache.get(url);
    await throttle();

    const res = await fetch(url, {
      headers: { Accept: "application/json" },
    });

    if (res.status === 404) {
      // Busca sem resultados retorna 404 no Scryfall.
      const empty = { object: "list", total_cards: 0, data: [], has_more: false };
      cache.set(url, empty);
      return empty;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.details || `Erro ${res.status} ao consultar o Scryfall`);
    }

    const json = await res.json();
    cache.set(url, json);
    return json;
  }

  // Toda a aplicação é restrita ao formato Commander. Qualquer busca é
  // envolvida por este filtro — o usuário nunca vê cartas fora do formato.
  const FORMAT_FILTER = "legal:commander";

  /**
   * Busca cartas. Aceita a sintaxe de busca do Scryfall.
   * O resultado é SEMPRE restrito ao formato Commander.
   * @param {string} query  ex: "lightning bolt", "t:creature c:r cmc<=2"
   * @param {object} opts    { page, unique, order }
   * @returns {Promise<{cards, totalCards, hasMore, nextPage}>}
   */
  async function search(query, opts = {}) {
    const raw = (query || "").trim();
    if (!raw) return { cards: [], totalCards: 0, hasMore: false, nextPage: null };

    // Envolve a busca do usuário em parênteses (preserva OR) e força o formato.
    const q = `(${raw}) ${FORMAT_FILTER}`;

    const params = new URLSearchParams({
      q,
      unique: opts.unique || "cards",
      order: opts.order || "name",
      dir: opts.dir || "auto",
      page: String(opts.page || 1),
    });
    const url = `${API}/cards/search?${params.toString()}`;
    const json = await getJSON(url);

    return {
      cards: json.data || [],
      totalCards: json.total_cards || 0,
      hasMore: !!json.has_more,
      nextPage: json.has_more ? (opts.page || 1) + 1 : null,
    };
  }

  /**
   * Lista as coleções (sets) do Scryfall, ordenadas da mais recente para a mais
   * antiga. Cacheada por URL (getJSON). Usada pelo filtro de coleções.
   * @returns {Promise<Array<{code, name, released_at}>>}
   */
  async function sets() {
    const json = await getJSON(`${API}/sets`);
    return (json.data || [])
      .map((s) => ({ code: s.code, name: s.name, released_at: s.released_at || "" }))
      .sort((a, b) => (b.released_at || "").localeCompare(a.released_at || ""));
  }

  /** Retorna a melhor URL de imagem disponível para a carta. */
  function imageOf(card, size = "normal") {
    if (card.image_uris && card.image_uris[size]) return card.image_uris[size];
    // Cartas de duas faces (ex: DFCs) guardam imagem dentro de card_faces.
    if (card.card_faces && card.card_faces[0] && card.card_faces[0].image_uris) {
      return card.card_faces[0].image_uris[size];
    }
    return null;
  }

  window.Scryfall = { search, sets, imageOf };
})();
