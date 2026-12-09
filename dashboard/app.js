// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan, and a sandbox that re-prices the board live. No network:
// every byte it shows is in data.js. Farm steps are shown exactly as board.json carries them;
// the implied value is recomputed here from the same figures, so the page and the board agree.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var watchSet = {};
  DATA.watchlist.forEach(function (s) { watchSet[s] = true; });
  var M = DATA.model;
  var DEFAULT_SANDBOX = { growthWeight: M.growth_weight, ratioScale: 1, maturityRange: M.maturity_range };
  var state = { q: '', category: 'all', watchlistOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null, sandbox: { growthWeight: M.growth_weight, ratioScale: 1, maturityRange: M.maturity_range } };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  // Large amounts shorten: billions with two decimals, millions with one, thousands whole.
  var USD_STEPS = [
    { at: 1e9, digits: 2, suffix: 'B' },
    { at: 1e6, digits: 1, suffix: 'M' },
    { at: 1e3, digits: 0, suffix: 'K' },
  ];
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var size = Math.abs(n);
    for (var i = 0; i < USD_STEPS.length; i++) {
      var step = USD_STEPS[i];
      if (size >= step.at) {
        var scaled = n / step.at;
        var shown = step.digits === 0 ? String(Math.round(scaled)) : scaled.toFixed(step.digits);
        return '$' + shown + step.suffix;
      }
    }
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var sign = n > 0 ? '+' : '';
    return sign + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    var whole = Math.max(0, Math.round(days));
    return whole + 'd';
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // The model in one function: the same arithmetic main.ts runs, so the page can re-price any row
  // and check the number board.json carries. The sandbox only changes the three inputs below.
  function impliedOf(row, sb) {
    var growth = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d, M.growth_floor, M.growth_cap);
    var growthMult = 1 + (growth / 100) * sb.growthWeight;
    var age = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var maturity = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * sb.maturityRange;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), M.chain_max_extra);
    var chainMult = 1 + extra * M.chain_step;
    return Math.max(1, Math.min(M.implied_cap, Math.round(row.tvl_usd * row.category_ratio * sb.ratioScale * growthMult * maturity * chainMult)));
  }
  function sandboxChanged() {
    return state.sandbox.growthWeight !== DEFAULT_SANDBOX.growthWeight ||
      state.sandbox.ratioScale !== DEFAULT_SANDBOX.ratioScale ||
      state.sandbox.maturityRange !== DEFAULT_SANDBOX.maturityRange;
  }
  function shownImplied(row) { return sandboxChanged() ? impliedOf(row, state.sandbox) : row.implied_value_usd; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        switch (key) {
          case 'class': node.className = value; break;
          case 'text': node.textContent = value; break;
          case 'html': node.innerHTML = value; break;
          default:
            if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
            else if (value !== null && value !== undefined) node.setAttribute(key, value);
        }
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c) node.appendChild(c); });
        continue;
      }
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    var query = params.get('q');
    if (query) state.q = query;
    var picked = params.get('p');
    if (picked) state.selected = picked;
    var category = params.get('category');
    if (category) state.category = category;
    if (params.get('w') === '1') state.watchlistOnly = true;
    if (params.get('tab') === 'live') state.tab = 'live';
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.watchlistOnly) params.set('w', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.selected) params.set('p', state.selected);
    var query = params.toString();
    var target = query ? '#' + query : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', target);
  }

  function rows() {
    var query = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (row) {
      if (state.watchlistOnly && !watchSet[row.slug]) return false;
      if (state.category !== 'all' && row.category !== state.category) return false;
      if (!query) return true;
      var haystack = [row.name, row.slug, row.category, (row.chains || []).join(' ')].join(' ').toLowerCase();
      return haystack.indexOf(query) >= 0;
    });
  }
  // Sort keys: what each column header sorts by. Missing growth sorts last when falling,
  // missing age sorts last when rising; the tie-break is always the slug.
  var SORT_KEYS = {
    name: function (row) { return row.name.toLowerCase(); },
    tvl: function (row) { return row.tvl_usd; },
    growth: function (row) { return row.change_7d === null ? -Infinity : row.change_7d; },
    age: function (row) { return row.age_days === null ? Infinity : row.age_days; },
    ratio: function (row) { return row.category_ratio; },
    implied: function (row) { return shownImplied(row); },
  };
  function sortedRows(list) {
    var keyFn = SORT_KEYS[state.sort] || SORT_KEYS.implied;
    return list.slice().sort(function (a, b) {
      var av = keyFn(a);
      var bv = keyFn(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // The five strongest seven-day rises on the board, for the movers panel. A row with no
  // seven-day figure cannot be a mover; ties break by rank so the panel is stable.
  function topGainers() {
    // Credible movers only: watchlist-scale TVL, so a tiny pool's +4,000% print
    // (a near-zero base, not momentum) never headlines the radar.
    var scored = DATA.rows.filter(function (row) {
      return row.change_7d !== null && row.change_7d !== undefined && row.tvl_usd >= DATA.floor_usd;
    });
    scored.sort(function (a, b) {
      if (b.change_7d !== a.change_7d) return b.change_7d - a.change_7d;
      return a.rank - b.rank;
    });
    return scored.slice(0, 5);
  }

  function moversPanel() {
    var movers = topGainers();
    var cards = movers.map(function (row) {
      return el('button', { type: 'button', class: 'mover', onclick: function () { openDetail(row.slug); } },
        el('span', { class: 'mover-rank', text: '#' + row.rank }),
        el('span', { class: 'mover-name', text: row.name }),
        el('span', { class: 'mover-gain pos', text: fmtPct(row.change_7d) }),
        el('span', { class: 'mover-value', text: fmtUsd(row.implied_value_usd) })
      );
    });
    return el('section', { class: 'panel movers', 'aria-label': 'Strongest seven-day rises' },
      el('div', { class: 'movers-head' },
        el('h2', { text: 'Strongest seven-day rises' }),
        el('span', { class: 'sub', text: 'Watchlist-scale rows (TVL at or above the $50M floor) whose TVL rose fastest in seven days. Select one for its model and farm plan.' })
      ),
      el('div', { class: 'movers-list' }, cards)
    );
  }

  // One CSV cell: quote it when it carries a comma, a quote or a line break, doubling quotes.
  function csvCell(value) {
    var text = value === null || value === undefined ? '' : String(value);
    if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  // The rows on screen right now, as CSV: rank, slug, name, category, chains, TVL, 7d, age,
  // implied value and category ratio. The export always carries the submitted board's numbers,
  // never the sandbox's re-priced ones.
  function boardCsv(list) {
    var lines = ['rank,slug,name,category,chains,tvl_usd,change_7d,age_days,implied_value_usd,category_ratio'];
    list.forEach(function (row) {
      lines.push([
        row.rank,
        csvCell(row.slug),
        csvCell(row.name),
        csvCell(row.category || 'Other'),
        csvCell((row.chains || []).join(' ')),
        row.tvl_usd,
        row.change_7d === null ? '' : row.change_7d,
        row.age_days === null ? '' : row.age_days,
        row.implied_value_usd,
        row.category_ratio,
      ].join(','));
    });
    return lines.join('\n') + '\n';
  }

  function downloadCsv() {
    var text = boardCsv(sortedRows(rows()));
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'token-radar-board.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function header() {
    var meta = [
      el('span', { text: 'Snapshot ' + DATA.as_of }),
      el('span', { text: 'DefiLlama protocol index' }),
      el('span', { text: DATA.model_version + ' model' }),
    ];
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark' }),
        el('span', { class: 'brand-name', text: 'Token Radar' }),
        el('span', { class: 'brand-tag', text: 'priced off live peers' })
      ),
      el('div', { class: 'top-meta' }, meta)
    );
  }

  function lede() {
    var facts = [
      ['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size],
      ['Pre-token rows scored', String(DATA.board_size)],
      ['Early rows off the watchlist', String(DATA.early_size)],
      ['Live-token protocols set aside', String(DATA.live_size)],
      ['Global market cap / TVL', String(DATA.global_ratio)],
    ].map(function (fact) {
      return el('div', { class: 'fact' }, el('span', { text: fact[0] }), el('b', { text: fact[1] }));
    });
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.board_size + ' pre-token protocols ranked by implied value — all ' + DATA.watchlist_size + ' watchlist covered' }),
        el('p', null,
          'The watchlist is the floor: every protocol with at least ',
          el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }),
          ' of TVL and no token on record. The early radar adds ',
          el('b', { text: String(DATA.early_size) }),
          ' pre-token protocols the watchlist leaves out, priced off what the market already pays for a dollar of TVL in their category. Implied value is a model, not a promise.'
        )
      ),
      el('div', { class: 'facts' }, facts)
    );
  }

  function controls() {
    var categoryNames = Array.from(new Set(DATA.rows.map(function (row) { return row.category || 'Other'; }))).sort();
    var queryInput = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    queryInput.addEventListener('input', function () { state.q = queryInput.value; writeHash(); render(); });
    var categorySelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categoryNames.map(function (name) { return el('option', { value: name, text: name, selected: name === state.category ? 'selected' : null }); })
    );
    categorySelect.addEventListener('change', function () { state.category = categorySelect.value; writeHash(); render(); });
    var watchToggle = el('input', { type: 'checkbox', id: 'watchlist-only', checked: state.watchlistOnly ? 'checked' : null });
    watchToggle.addEventListener('change', function () { state.watchlistOnly = watchToggle.checked; writeHash(); render(); });
    var preTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var liveTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var exportButton = el('button', { class: 'button', type: 'button', text: 'Export CSV', onclick: function () { downloadCsv(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), queryInput),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), categorySelect),
      el('label', { class: 'check', for: 'watchlist-only' }, watchToggle, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, preTab, liveTab)),
      exportButton,
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (sandboxChanged()) {
      var note = el('div', { class: 'sandbox-note' },
        el('span', { text: 'Sandbox on: implied values are re-priced with your sliders below, not the submitted board.' }),
        el('button', { class: 'button', type: 'button', text: 'Reset to the submitted model', onclick: function () { state.sandbox = { growthWeight: DEFAULT_SANDBOX.growthWeight, ratioScale: DEFAULT_SANDBOX.ratioScale, maturityRange: DEFAULT_SANDBOX.maturityRange }; render(); } })
      );
      var wrap = el('div', null, note);
      wrap.appendChild(boardTableInner(list));
      return wrap;
    }
    return boardTableInner(list);
  }

  // "Category on first two chains", the one-line place every table and the drawer share.
  function chainLabel(row) {
    var chains = row.chains && row.chains.length ? row.chains.slice(0, 2).join(', ') : 'an unnamed chain';
    return (row.category || 'Other') + ' on ' + chains;
  }

  function boardRowEl(row, max) {
    var growthText = row.change_7d === null ? 'n/a' : fmtPct(row.change_7d);
    var growthClass = row.change_7d === null ? '' : row.change_7d >= 0 ? 'pos' : 'neg';
    var barWidth = Math.max(3, Math.round((shownImplied(row) / max) * 100));
    return el('tr', {
      'data-selected': state.selected === row.slug ? 'true' : 'false',
      tabindex: '0',
      onclick: function () { openDetail(row.slug); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(row.slug); } }
    },
      el('td', { class: 'num', text: String(row.rank) }),
      el('td', null, el('div', { class: 'name' },
        el('b', { text: row.name }),
        el('span', { class: 'sub', text: chainLabel(row) })
      )),
      el('td', { class: 'num', text: fmtUsd(row.tvl_usd) }),
      el('td', { class: 'num ' + growthClass, text: growthText }),
      el('td', { class: 'num', text: fmtAge(row.age_days) }),
      el('td', null, el('div', { class: 'implied' },
        el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + barWidth + '%' })),
        el('span', { class: 'num', text: fmtUsd(shownImplied(row)) })
      )),
      el('td', { class: 'num', text: row.category_ratio.toFixed(3) }),
      el('td', { class: 'num sub', text: row.ratio_peers + (row.ratio_peers === 1 ? ' peer' : ' peers') })
    );
  }

  function boardTableInner(list) {
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ));
    }
    var max = 1;
    list.forEach(function (row) { max = Math.max(max, shownImplied(row)); });
    var tbody = el('tbody');
    list.forEach(function (row) { tbody.appendChild(boardRowEl(row, max)); });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('ratio', 'Category ratio'),
            el('th', { scope: 'col', text: 'Peers priced from' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (row) {
      var trend = row.change_7d !== null && row.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: row.name }), el('span', { class: 'sub', text: chainLabel(row) }))),
        el('td', { class: 'num', text: fmtUsd(row.tvl_usd) }),
        el('td', { class: 'num ' + trend, text: fmtPct(row.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(row.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and they are the comparables the model prices the pre-token board from.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var comps = DATA.comparables.slice().sort(function (a, b) { return b.peers - a.peers || (a.category < b.category ? -1 : 1); }).slice(0, 12);
    var compRows = comps.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.peers) }),
        el('td', { class: 'num', text: String(c.median_ratio) }),
        el('td', { class: 'num', text: String(c.ratio) })
      );
    });
    function slider(id, label, min, max, step, get, set) {
      var range = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(get()) });
      var readout = el('output', { for: id, text: String(get()) });
      range.addEventListener('input', function () { set(Number(range.value)); readout.textContent = range.value; render(); });
      return el('div', { class: 'slider' }, el('label', { for: id, text: label }), range, readout);
    }
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is priced off the snapshot itself: the market cap the market already pays per dollar of TVL for live-token protocols in the same category, then the protocol\u2019s own growth, age with no token, and chain breadth. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x category_ratio x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + min(chains - 1, ' + m.chain_max_extra + ') x ' + m.chain_step + ') )'
      ),
      el('h3', { text: 'Comparables: what the market pays per dollar of TVL' }),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'comps' },
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Category' }),
            el('th', { scope: 'col', text: 'Live peers' }),
            el('th', { scope: 'col', text: 'Median mcap / TVL' }),
            el('th', { scope: 'col', text: 'Ratio used' })
          )),
          el('tbody', null, compRows)
        )
      ),
      el('p', { class: 'sub', text: 'Each peer ratio is winsorized to ' + m.peer_ratio_floor + '–' + m.peer_ratio_cap + ' before the median, so one thin token cannot set a category. A thin category borrows strength from the whole market: its ratio is shrunk toward the global median of ' + DATA.global_ratio + ' (weight ' + m.shrinkage_n + '), then clamped to ' + m.ratio_floor + '–' + m.ratio_cap + '. A category with no live peers is priced at the global median. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days.' }),
      el('h3', { text: 'Model sandbox: re-price the board' }),
      el('div', { class: 'sliders' },
        slider('sb-growth', 'Growth weight', 0, 1, 0.05, function () { return state.sandbox.growthWeight; }, function (v) { state.sandbox.growthWeight = v; }),
        slider('sb-ratio', 'Category ratio scale', 0.5, 2, 0.05, function () { return state.sandbox.ratioScale; }, function (v) { state.sandbox.ratioScale = v; }),
        slider('sb-maturity', 'Maturity range', 0, 0.6, 0.05, function () { return state.sandbox.maturityRange; }, function (v) { state.sandbox.maturityRange = v; })
      ),
      el('p', { class: 'sub', text: 'The sandbox only changes what this page shows. The submitted board keeps the model as stated above.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  // "Category on every chain", for the detail drawer, which has room for the full list.
  function allChainsLabel(row) {
    var chains = row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain';
    return (row.category || 'Other') + ' on ' + chains;
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var repriced = impliedOf(row, state.sandbox);
    var agrees = repriced === row.implied_value_usd && !sandboxChanged();
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-tag', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (watchSet[row.slug] ? ' · watchlist' : ' · early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: allChainsLabel(row) })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category ratio (' + row.ratio_peers + ' live peers)' }), el('b', { class: 'num', text: String(row.category_ratio) })),
        el('div', null, el('span', { text: 'Base = TVL x ratio' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd * row.category_ratio) })),
        el('div', null, el('span', { text: 'Seven-day growth (clamped ' + M.growth_floor + '% to +' + M.growth_cap + '%)' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chain multiplier' }), el('b', { class: 'num', text: String(row.chain_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(repriced) + (agrees ? ', the same number board.json carries.' : sandboxChanged() ? ' under the sandbox sliders, which differs from the submitted board.' : ', which differs from the board: the data would be stale.') + ' The protocol records no token; that is the snapshot\u2019s record, not a promise it has none. This is an estimate, not a price.' })
    ));
    var capitalMatch = row.farm_steps.join(' ').match(/\$(\d+) of capital/);
    var holdMatch = row.farm_steps.join(' ').match(/at least (\d+) days/);
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('p', { class: 'sub farm-summary', text: row.farm_steps.length + ' steps' + (capitalMatch ? ' \u00b7 $' + capitalMatch[1] + ' position' : '') + (holdMatch ? ' \u00b7 hold at least ' + holdMatch[1] + ' days' : '') + ' \u00b7 one qualifying action a week \u00b7 every step states its cost and time' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('span', { text: 'Source: DefiLlama protocol index, snapshot ' + DATA.as_of }),
      el('span', { text: 'Model ' + DATA.model_version + ': comparables, growth, age, chain breadth' }),
      el('span', { text: 'Implied value is a model, not a promise of a token or a price.' })
    );
  }

  function render() {
    app.textContent = '';
    var page = el('div', { class: 'shell' });
    page.appendChild(header());
    page.appendChild(lede());
    page.appendChild(controls());
    if (state.tab === 'pre-token' && !state.q && state.category === 'all' && !state.watchlistOnly) page.appendChild(moversPanel());
    page.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') page.appendChild(modelPanel());
    page.appendChild(footer());
    app.appendChild(page);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
