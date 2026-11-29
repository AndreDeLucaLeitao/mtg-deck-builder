# MTG Deck Builder

Aplicação **local** para montar decks de Magic: The Gathering (formato **Commander/EDH**)
usando a API do [Scryfall](https://scryfall.com/docs/api).

## Como rodar

**Abra o `index.html` com dois cliques.** Não há servidor, instalação nem chave de API.

> As cartas, imagens e buscas vêm do **Scryfall** (via internet). Tudo o mais — montagem,
> análise e persistência do deck — roda 100% no seu navegador.
>
> Se o navegador bloquear algo no `file://`, sirva a pasta localmente:
> `python -m http.server 8000` e abra `http://localhost:8000`.

> **Formato Commander:** todas as buscas são restritas automaticamente a cartas legais no
> formato Commander (`legal:commander`) — você nunca vê cartas fora do formato.

## Como usar

- **Buscar:** digite na barra de busca. Aceita a [sintaxe do Scryfall](https://scryfall.com/docs/syntax), ex:
  - `lightning bolt`
  - `t:creature c:red cmc<=2` (criaturas vermelhas de custo ≤ 2)
  - `set:mh3 r:mythic` (míticas de Modern Horizons 3)
- **Reset:** limpa a busca e volta à tela inicial (comandantes populares).
- **Filtro de tipos:** a barra de botões (Criatura, Instantânea, Terreno…) fica sempre
  visível. Clique para **ligar/desligar** cada tipo e escolher o que ver na galeria.
- **Montar deck:** abre um wizard para escolher o **comandante** (define a identidade de
  cor) e uma **estrutura** (template pronto ou contagens próprias por função).
- **Adicionar ao deck:** clique na carta (ou no `+`).
- **Ajustar quantidade / remover:** use os botões no painel do deck à direita.
- **✨ Completar deck:** completa o resto do deck **automaticamente** até **100 cartas**,
  seguindo boas práticas de EDH e analisando as **criaturas** do deck (tribos, mecânicas,
  cores e coleção), com:
  - **Singleton** (no máx. 1 cópia de cada carta não-básica);
  - **Cores das criaturas** (`id<=`): nunca adiciona algo que gaste mana fora delas;
  - **Coleção priorizada**: usa a(s) coleção(ões) das criaturas primeiro e completa com
    staples de qualquer coleção quando necessário.

  Ao final, um resumo mostra quantas cartas foram adicionadas por função.
  *Requer pelo menos 10 criaturas no deck (quando fora do modo "Montar deck").*
- **📊 Análise:** abre um painel com:
  - **Validação** do deck (tamanho 100, faixa de terrenos 35–40, singleton, identidade de cor);
  - **Curva de mana** (barras por custo, exclui terrenos, com custo médio);
  - **Distribuição por cor** (cores do MTG, sempre rotuladas);
  - **Distribuição por tipo** (criaturas, terrenos, etc.).
- **Exportar:** gera um `.txt` no formato `quantidade nome` (um por linha).
- O deck é salvo automaticamente no navegador (localStorage).

## Estrutura

```
index.html          # marcação + layout
css/styles.css      # estilos (tema escuro)
js/scryfall.js      # camada da API do Scryfall (busca + rate limit + cache + filtro Commander)
js/filters.js       # barra de filtros de tipo + ordenação
js/templates.js     # templates de estrutura de deck (dados)
js/roles.js         # funções do deck (terrenos, ramp, remoção…) e rótulos
js/build.js         # sessão de montagem (comandante, identidade de cor, metas)
js/deck.js          # modelo do deck em memória + persistência
js/suggest.js       # análise de sinergia das criaturas (cores, coleção, temas)
js/autocomplete.js  # completar deck por heurística (via Scryfall)
js/stats.js         # estatísticas e validação (curva de mana, cores, tipos, regras)
js/ui.js            # renderização da galeria, filtro de tipos e painel
js/app.js           # orquestração e eventos (ponto de entrada)
```

## Sobre o "Completar deck"

A análise e a montagem são feitas **100% no navegador, só com dados do Scryfall**.

O motor identifica os temas das criaturas (tribo dominante, mecânicas no texto, cores e
coleção) e completa o deck buscando as cartas **mais jogadas** (ordem por popularidade no
EDHREC) em cada função do template. Como a ordem reflete o que decks reais usam, o resultado
é um deck coerente — mas a seleção é **por padrão/heurística**, não pela leitura carta-a-carta
de decklists.

### Template de boas práticas (100 cartas)

| Função              | Alvo |
|---------------------|------|
| Terrenos            | 38   |
| Ramp                | 10   |
| Compra de cartas    | 10   |
| Remoção pontual     | 10   |
| Board wipes         | 3    |
| Tema / sinergia     | ~29  |

## Roadmap

- [x] Busca ao vivo (restrita a Commander), galeria, montagem e persistência do deck.
- [x] Reset da busca e filtro de tipos sempre visível.
- [x] Autocomplete do deck via análise das criaturas + template de boas práticas.
- [x] Painel de análise: curva de mana, cores, tipos e validação das regras.
- [x] Wizard de montagem com comandante + estrutura (template ou contagens próprias).
- [ ] Navegação/busca offline total (base local de cartas).
- [ ] Importar lista completa.
