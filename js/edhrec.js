/*
 * edhrec.js — popularidade de cartas POR comandante, via EDHREC.
 *
 * Diferente do order=edhrec do Scryfall (popularidade GLOBAL da carta), aqui
 * usamos o quanto cada carta é jogada ESPECIFICAMENTE com um comandante.
 *
 * Fonte: https://json.edhrec.com/pages/commanders/<slug>.json
 *   - CORS liberado (Access-Control-Allow-Origin: *), então consome do navegador.
 *   - Cada carta traz num_decks (decks do comandante que a jogam) e
 *     potential_decks (total de decks do comandante) → % de inclusão.
 *
 * Exposto como window.EDHREC.
 */
window.EDHREC = (function () {
  "use strict";

  const BASE = "https://json.edhrec.com/pages/commanders/";
  const cache = new Map(); // slug -> Map(nomeNormalizado -> { num, pct })
  const DIACRITICS = /[̀-ͯ]/g;

  // Normaliza nome de carta para casar Scryfall × EDHREC (face frontal, sem acento).
  function norm(name) {
    return (name || "").split("//")[0].trim().toLowerCase()
      .normalize("NFD").replace(DIACRITICS, "");
  }

  // Slug do comandante no padrão do EDHREC (ex: "Atraxa, Praetors' Voice" →
  // "atraxa-praetors-voice"): minúsculas, sem acento, apóstrofos/vírgulas
  // removidos, demais não-alfanuméricos viram hífen.
  function slugify(name) {
    return (name || "").split("//")[0].toLowerCase()
      .normalize("NFD").replace(DIACRITICS, "")
      .replace(/['’,]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  /**
   * Mapa de popularidade das cartas para um comandante.
   * @returns {Promise<Map<string, {num:number, pct:number}>>} vazio se falhar.
   */
  async function popularity(commander) {
    if (!commander || !commander.name) return new Map();
    const slug = slugify(commander.name);
    if (cache.has(slug)) return cache.get(slug);

    const map = new Map();
    try {
      const res = await fetch(`${BASE}${slug}.json`, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const d = await res.json();
        const lists = (d.container && d.container.json_dict && d.container.json_dict.cardlists) || [];
        for (const list of lists) {
          for (const v of list.cardviews || []) {
            const key = norm(v.name);
            const num = v.num_decks || 0;
            const pot = v.potential_decks || 0;
            const prev = map.get(key);
            // Uma carta pode aparecer em várias listas; fica a maior contagem.
            if (!prev || num > prev.num) {
              map.set(key, { num, pct: pot ? Math.round((num / pot) * 100) : 0 });
            }
          }
        }
      }
    } catch (_) {
      // Rede/CORS indisponível: devolve mapa vazio → galeria não reordena.
    }
    cache.set(slug, map);
    return map;
  }

  return { popularity, norm, slugify };
})();
