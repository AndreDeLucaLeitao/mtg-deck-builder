/*
 * templates.js — estruturas de deck pré-definidas (modo Simplificado).
 *
 * Cada template distribui as 99 cartas (fora o comandante) por FUNÇÃO, seguindo
 * os ratios mais recomendados para Commander/EDH:
 *   ~38 terrenos · ~10 ramp · ~10 compra · ~8–13 remoção · ~3 wipes · resto tema.
 * Ajustado por arquétipo: aggro corre menos terreno e mais ameaças; control corre
 * mais compra e interação. Fontes: tappeddecks.com, packgoblin.com, spellweave.app.
 *
 * targets.{land,ramp,draw,removal,wipe,theme} — sempre somam 99.
 * Exposto como window.DECK_TEMPLATES.
 */
window.DECK_TEMPLATES = [
  {
    key: "balanced",
    label: "Balanceado (Midrange)",
    hint: "O template padrão. Bom ponto de partida para quase qualquer comandante.",
    targets: { land: 38, ramp: 10, draw: 10, removal: 9, wipe: 3, theme: 29 },
  },
  {
    key: "aggro",
    label: "Aggro / Voltron",
    hint: "Curva baixa e muitas ameaças. Menos terrenos, foco em pressão rápida.",
    targets: { land: 35, ramp: 8, draw: 8, removal: 8, wipe: 2, theme: 38 },
  },
  {
    key: "control",
    label: "Control",
    hint: "Muita compra e interação, poucas criaturas. Vence no longo jogo.",
    targets: { land: 38, ramp: 10, draw: 13, removal: 13, wipe: 5, theme: 20 },
  },
  {
    key: "combo",
    label: "Combo",
    hint: "Mais ramp e compra para achar e proteger as peças de combo.",
    targets: { land: 36, ramp: 12, draw: 12, removal: 8, wipe: 2, theme: 29 },
  },
  {
    key: "tokens",
    label: "Tokens / Go-wide",
    hint: "Enche o tabuleiro de criaturas e fecha com payoffs em massa.",
    targets: { land: 37, ramp: 10, draw: 10, removal: 8, wipe: 2, theme: 32 },
  },
];
