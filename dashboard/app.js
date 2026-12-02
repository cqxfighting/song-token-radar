// app.js: the token radar's page. One dataset (window.RADAR, written by main.ts), no fetch, no network.
//
// What it does:
//   - renders the header's totals, all of them counted from the rows;
//   - renders the ranked board, sortable on six columns, filterable by view, wait, category, chain,
//     size and the watchlist, with a search over names, categories and chains;
//   - opens a detail view for a row: the model's arithmetic term by term, the plan's steps with their
//     cost and time, and where the protocol sits in its own history;
//   - re-runs the same arithmetic in the page when a reader moves a constant in the what-if panel, so
//     the ranking's sensitivity is visible instead of asserted;
//   - draws the measured multiples and the trading protocols beside the board.

(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:24px;color:#f4736b">No dataset: data.js did not load.</p>');
    return;
  }

  var ROWS = D.rows;
  var LIVE = D.live;
  var MODEL = D.model;

  // The what-if constants start at the server's own, so a reader's first move is the only difference
  // between the page's ranking and board.json's.
  var TWEAK = { growthWeight: MODEL.growth_weight, horizon: MODEL.patience_horizon_days, scale: 1 };

  var state = {
    view: 'board',
    window: 'all',
    category: 'all',
    chain: 'all',
    size: 'all',
    watchOnly: false,
    q: '',
    sort: 'rank',
    dir: 1,
    open: null
  };

  // ------------------------------------------------------------------ helpers

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(v) {
    if (!isFinite(v)) return 'n/a';
    var a = Math.abs(v);
    if (a >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(0) + 'K';
    return '$' + v.toFixed(a < 10 ? 2 : 0);
  }

  function pct(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    var d = digits === undefined ? 2 : digits;
    return (v > 0 ? '+' : '') + v.toFixed(d) + '%';
  }

  function mult(v) { return v.toFixed(3) + 'x'; }

  function days(v) {
    if (v === null || v === undefined) return 'no date';
    if (v < 60) return v + 'd';
    if (v < 730) return Math.round(v / 30.4) + 'mo';
    return (v / 365).toFixed(1) + 'y';
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function dayOf(iso) {
    var t = Date.parse(iso + 'T00:00:00Z');
    return isFinite(t) ? t : null;
  }

  // ------------------------------------------------------------------ the model, re-run in the page

  // The band the model reads for a TVL: interpolation in log space between band centres, exactly as
  // lib/model.ts's multipleFor does, driven by the server's measured bands.
  var BANDS = D.calibration.bands;

  function bandCentre(b) {
    return b.hi_usd === null ? b.lo_usd * 4 : Math.sqrt(Math.max(b.lo_usd, 1) * b.hi_usd);
  }

  function multipleFor(tvl) {
    var i = 0;
    for (var k = 1; k < BANDS.length; k++) if (tvl < BANDS[k].lo_usd) { i = k - 1; break; } else { i = k; }
    var here = BANDS[i];
    var prev = BANDS[i - 1];
    var next = BANDS[i + 1];
    var hereC = bandCentre(here);
    if (tvl <= hereC) {
      if (!prev) return here.median_multiple;
      var a = bandCentre(prev), b = hereC;
      if (tvl <= a) return prev.median_multiple;
      var t = (Math.log(tvl) - Math.log(a)) / (Math.log(b) - Math.log(a));
      return prev.median_multiple + (here.median_multiple - prev.median_multiple) * t;
    }
    if (!next) return here.median_multiple;
    var a2 = hereC, b2 = bandCentre(next);
    if (tvl >= b2) return next.median_multiple;
    var t2 = (Math.log(tvl) - Math.log(a2)) / (Math.log(b2) - Math.log(a2));
    return here.median_multiple + (next.median_multiple - here.median_multiple) * t2;
  }

  // One row under the reader's constants: the same product of the same four dampers.
  function revalue(row) {
    var momentum = 1 + TWEAK.growthWeight * Math.tanh(row.growth_pct / MODEL.growth_scale);
    var age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
    var patience = MODEL.patience_floor + (1 - MODEL.patience_floor) *
      (Math.min(Math.max(age, 0), TWEAK.horizon) / TWEAK.horizon);
    var base = row.tvl_usd * multipleFor(row.tvl_usd) * TWEAK.scale;
    // patience is re-derived here; base and the rest are the server's own terms, so a reader who moves
    // nothing sees the server's numbers.
    return base * momentum * patience * row.breadth_multiplier * row.trust_multiplier * MODEL.pre_token_premium;
  }

  var tweaked = TWEAK.growthWeight !== MODEL.growth_weight ||
    TWEAK.horizon !== MODEL.patience_horizon_days || TWEAK.scale !== 1;

  // ------------------------------------------------------------------ header

  function renderHeader() {
    var s = D.stats;
    $('brand-ver').textContent = D.model_version;
    $('rail-meta').innerHTML =
      'snapshot <b>' + esc(D.as_of) + '</b><br>' +
      s.protocols + ' protocols over $5M<br>' +
      s.watchlist + ' on the watchlist';
    $('stamp-line').textContent = 'as of ' + D.as_of;
    $('stamp-note').textContent = 'floor ' + money(D.floor_usd) + ' TVL, no token recorded';
    $('lede').innerHTML =
      'Every protocol in this snapshot that records <b>no token yet</b>, ranked by the value a token would carry ' +
      'if the protocol\'s record stayed as it is. The value is built from three columns only: TVL, the seven-day ' +
      'move, and how long the protocol has run without selling a supply. The multiple in it is measured from the ' +
      '<b>' + D.calibration.pooled_n + '</b> protocols in the same file whose token already trades.';

    var cards = [
      ['Rows ranked', String(s.rows), s.early_rows + ' under the ' + money(D.floor_usd) + ' floor, ' + (s.rows - s.early_rows) + ' from the watchlist'],
      ['Implied value', money(s.total_implied_usd), 'over ' + money(s.total_tvl_usd) + ' of TVL in the board'],
      ['Median wait', s.median_age_days + ' days', s.overdue_rows + ' rows past 18 months with no token'],
      ['Measured multiple', mult(D.calibration.pooled_median), 'median market cap / TVL across ' + D.calibration.pooled_n + ' trading protocols'],
      ['Plan budget', money(s.gas_budget_usd), 'gas to run every plan in the board once']
    ];
    $('stats').innerHTML = cards.map(function (c) {
      return '<div class="stat"><div class="stat-k">' + esc(c[0]) + '</div>' +
        '<div class="stat-v">' + esc(c[1]) + '</div><div class="stat-s">' + esc(c[2]) + '</div></div>';
    }).join('');

    $('foot-model').textContent =
      'model ' + D.model_version + ' | growth weight ' + MODEL.growth_weight + ' | growth scale ' + MODEL.growth_scale +
      '% | patience floor ' + MODEL.patience_floor + ' over ' + MODEL.patience_horizon_days + 'd | breadth +' +
      MODEL.breadth_step + '/chain to ' + MODEL.breadth_cap + ' | pre-token premium ' + MODEL.pre_token_premium +
      ' | bands ' + BANDS.length + ' | source ' + D.source.split(',')[0];
    $('rail-foot').innerHTML =
      'Rank is the model\'s claim about a token that does not exist. Costs are estimates for a small position. ' +
      'Press <b>/</b> to search, <b>Esc</b> to close the detail view.';
  }

  // ------------------------------------------------------------------ filters

  function categories() {
    var seen = {};
    var out = [];
    ROWS.forEach(function (r) {
      var c = r.category || 'Uncategorised';
      if (!seen[c]) { seen[c] = 0; out.push(c); }
      seen[c]++;
    });
    out.sort(function (a, b) { return seen[b] - seen[a] || (a < b ? -1 : 1); });
    return { list: out, count: seen };
  }

  function chains() {
    var seen = {};
    var out = [];
    ROWS.forEach(function (r) {
      r.chains.forEach(function (c) {
        if (!seen[c]) { seen[c] = 0; out.push(c); }
        seen[c]++;
      });
    });
    out.sort(function (a, b) { return seen[b] - seen[a] || (a < b ? -1 : 1); });
    return out;
  }

  function renderFilters() {
    var cats = categories();
    var chips = ['<button class="chip' + (state.category === 'all' ? ' is-on' : '') + '" type="button" data-cat="all">All' +
      '<span class="n">' + ROWS.length + '</span></button>'];
    cats.list.forEach(function (c) {
      chips.push('<button class="chip' + (state.category === c ? ' is-on' : '') + '" type="button" data-cat="' + esc(c) + '">' +
        esc(c) + '<span class="n">' + cats.count[c] + '</span></button>');
    });
    $('category-chips').innerHTML = chips.join('');

    var sel = $('chain');
    var cur = state.chain;
    sel.innerHTML = '<option value="all">Every chain</option>' + chains().map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
  }

  function matches(r) {
    if (state.watchOnly && !r.on_watchlist) return false;
    if (state.window !== 'all' && r.launch_window !== state.window) return false;
    if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
    if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
    if (state.size === 'over' && r.tvl_usd < D.floor_usd) return false;
    if (state.size === 'under' && r.tvl_usd >= D.floor_usd) return false;
    if (state.q) {
      var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }

  function visible() {
    var rows = ROWS.filter(matches);
    var key = state.sort;
    var sign = state.dir;
    var pick = {
      rank: function (r) { return r.rank; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d === null ? -1e9 : r.change_7d); },
      age: function (r) { return -(r.age_days === null ? -1 : r.age_days); },
      multiple: function (r) { return -r.implied_multiple; },
      capital: function (r) { return -(r.gas_usd + r.capital_usd); },
      name: function (r) { return r.name.toLowerCase(); }
    }[key];
    rows.sort(function (a, b) {
      var x = pick(a), y = pick(b);
      if (x < y) return -1 * sign;
      if (x > y) return 1 * sign;
      return a.rank - b.rank;
    });
    return rows;
  }

  // ------------------------------------------------------------------ the board

  var COLUMNS = [
    { k: 'rank', label: '#', cls: 'num', sort: 'rank' },
    { k: 'name', label: 'Protocol', cls: '', sort: 'name' },
    { k: 'value', label: 'Implied value', cls: 'num', sort: 'rank' },
    { k: 'tvl', label: 'TVL', cls: 'num', sort: 'tvl' },
    { k: 'growth', label: '7d', cls: 'num', sort: 'growth' },
    { k: 'age', label: 'Wait', cls: '', sort: 'age' },
    { k: 'mult', label: 'M / TVL', cls: 'num', sort: 'multiple' },
    { k: 'plan', label: 'Plan', cls: 'num', sort: 'capital' }
  ];

  function renderHead() {
    $('board-head').innerHTML = '<tr>' + COLUMNS.map(function (c) {
      var arrow = state.sort === c.sort ? '<span class="arrow">' + (state.dir === 1 ? '↑' : '↓') + '</span>' : '';
      return '<th scope="col" class="' + c.cls + '" data-sort="' + c.sort + '">' + esc(c.label) + ' ' + arrow + '</th>';
    }).join('') + '</tr>';
  }

  var SORTS = {
    rank: 'implied value',
    tvl: 'TVL',
    growth: 'seven-day move',
    age: 'time with no token',
    multiple: 'implied multiple',
    capital: 'capital a plan needs',
    name: 'name'
  };

  function renderBoard() {
    renderHead();
    var rows = visible();
    var top = rows.length ? Math.max.apply(null, rows.map(function (r) { return r.implied_value_usd; })) : 1;
    var maxAge = Math.max(1095, Math.max.apply(null, ROWS.map(function (r) { return r.age_days || 0; })));

    $('board-body').innerHTML = rows.map(function (r) {
      var d = r.change_7d;
      var dcls = d === null ? 'flat' : d > 0.5 ? 'up' : d < -0.5 ? 'down' : 'flat';
      var barW = clamp((r.implied_value_usd / top) * 100, 2, 100);
      var ageW = clamp(((r.age_days || 0) / maxAge) * 100, 2, 100);
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.open === r.slug ? ' class="is-open"' : '') + '>' +
        '<td class="num"><span class="rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</span></td>' +
        '<td><div class="who"><span class="who-name">' + esc(r.name) + '</span>' +
          '<span class="who-meta">' + esc(r.category || 'No category') + ' · ' + esc(r.chains.slice(0, 3).join(', ') || 'no chain') + '</span>' +
          '<span class="tag ' + (r.on_watchlist ? 'watch' : 'early') + '">' + (r.on_watchlist ? 'watchlist' : 'under the floor') + '</span>' +
        '</div></td>' +
        '<td class="num"><div class="value"><span class="value-n">' + money(r.implied_value_usd) + '</span>' +
          '<span class="value-bar"><i style="width:' + barW.toFixed(1) + '%"></i></span></div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num"><span class="delta ' + dcls + '">' + pct(d, 1) + '</span></td>' +
        '<td><div class="age"><span class="age-n">' + days(r.age_days) + '</span>' +
          '<span class="age-bar ' + r.launch_window + '"><i style="width:' + ageW.toFixed(1) + '%"></i></span></div></td>' +
        '<td class="num">' + mult(r.implied_multiple) + '</td>' +
        '<td class="num"><span class="plan">' + money(r.gas_usd + r.capital_usd) + ' · ' + r.effort_days.toFixed(1) + 'h' +
          '<small>' + r.hold_days + 'd · ' + r.plan.length + ' steps</small></span></td>' +
      '</tr>';
    }).join('');

    $('board-empty').hidden = rows.length > 0;
    if (rows.length === 0) {
      $('board-empty').textContent = 'No row matches these filters. Reset them to see all ' + ROWS.length + ' rows.';
    }
    $('board-sub').innerHTML = '<b>' + rows.length + '</b> of <b>' + ROWS.length + '</b> rows shown, sorted by <b>' +
      esc(SORTS[state.sort] || state.sort) + '</b>' + (state.dir === -1 ? ' reversed' : '') +
      '. Rank is the model\'s, not the sort\'s. Click a row for its arithmetic and its plan.';
  }

  function renderLive() {
    var top = Math.max.apply(null, LIVE.map(function (r) { return Math.min(r.multiple, 100); }));
    $('live-body').innerHTML = LIVE.map(function (r) {
      var w = clamp((Math.min(r.multiple, 100) / top) * 90, 2, 90);
      var shown = r.multiple >= 100 ? '100x+' : mult(r.multiple);
      return '<tr><td class="name">' + esc(r.name) + (r.symbol ? ' <span class="who-meta">' + esc(r.symbol) + '</span>' : '') + '</td>' +
        '<td class="mono">' + esc(r.band) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num mono">' + money(r.mcap_usd) + '</td>' +
        '<td class="num mono">' + shown + '<span class="bar" style="width:' + w.toFixed(0) + 'px"></span></td></tr>';
    }).join('');
    $('live-sub').textContent = 'The ' + LIVE.length + ' protocols in this snapshot whose token already trades, by market cap, ' +
      'wrappers and exchanges included. The calibration reads only the ones that launched their own token, drops a ratio ' +
      'past ' + MODEL.multiple_outlier_cap + 'x as dust TVL, and takes the median band by band.';
  }

  // ------------------------------------------------------------------ the model panel

  function renderModel() {
    $('cal-note').innerHTML = 'For each TVL band, the median market cap divided by TVL across the protocols in that band whose ' +
      'token already trades <b>and</b> that launched it themselves: wrappers, bridges, staked receipts and exchange lines are ' +
      'left out, because their TVL is somebody else\'s asset and their ratio measures the wrapper. A ratio past ' +
      MODEL.multiple_outlier_cap + 'x is dropped as dust TVL. That leaves <b>' + D.calibration.pooled_n + '</b> records, pooled median <b>' +
      mult(D.calibration.pooled_median) + '</b>. A band with fewer than ' + MODEL.min_band_samples + ' records borrows the pooled ' +
      'median. The board reads the band its TVL falls in, interpolated in log space between band centres.';
    $('cal-table').innerHTML =
      '<thead><tr><th scope="col">Band</th><th scope="col" class="num">Records</th><th scope="col" class="num">Median mcap / TVL</th><th scope="col">Read from</th></tr></thead>' +
      '<tbody>' + BANDS.map(function (b) {
        var inBand = ROWS.some(function (r) { return r.tvl_usd >= b.lo_usd && (b.hi_usd === null || r.tvl_usd < b.hi_usd); });
        return '<tr' + (inBand ? ' class="hit"' : '') + '><td>' + esc(bandLabel(b.lo_usd, b.hi_usd)) + '</td>' +
          '<td class="num">' + b.n + '</td><td class="num mono">' + mult(b.median_multiple) + '</td>' +
          '<td>' + (b.source === 'band' ? 'its own median' : 'pooled, band too thin') + '</td></tr>';
      }).join('') + '</tbody>';

    $('formula').innerHTML =
      '<div><span>base</span><b>tvl_usd <i>×</i> multiple(<span class="c">band</span>)</b></div>' +
      '<div><span>momentum</span><b>1 <i>+</i> <span class="c">w</span> <i>×</i> tanh(clamp(7d, −60, 150) <i>÷</i> ' + MODEL.growth_scale + ')</b></div>' +
      '<div><span>patience</span><b>' + MODEL.patience_floor + ' <i>+</i> (1 <i>−</i> ' + MODEL.patience_floor + ') <i>×</i> min(age, ' + MODEL.patience_horizon_days + ') <i>÷</i> ' + MODEL.patience_horizon_days + '</b></div>' +
      '<div><span>breadth</span><b>1 <i>+</i> ' + MODEL.breadth_step + ' <i>×</i> min(chains <i>−</i> 1, ' + MODEL.breadth_cap + ')</b></div>' +
      '<div><span>trust</span><b>' + MODEL.trust_no_growth + ' no 7d <i>×</i> ' + MODEL.trust_no_listed_at + ' no date <i>×</i> ' + MODEL.trust_no_chains + ' no chain</b></div>' +
      '<div><span>implied</span><b>round(base <i>×</i> momentum <i>×</i> patience <i>×</i> breadth <i>×</i> trust <i>×</i> ' + MODEL.pre_token_premium + ')</b></div>';

    $('k-growth').value = String(MODEL.growth_weight);
    $('k-horizon').value = String(MODEL.patience_horizon_days);
    $('k-scale').value = '1';
    labelKnobs();
  }

  function labelKnobs() {
    $('k-growth-out').textContent = TWEAK.growthWeight.toFixed(2);
    $('k-horizon-out').textContent = TWEAK.horizon + 'd';
    $('k-scale-out').textContent = TWEAK.scale.toFixed(2) + 'x';
  }

  function bandLabel(lo, hi) {
    var f = function (v) {
      return v >= 1e9 ? (Math.round(v / 1e8) / 10) + 'B' : v >= 1e6 ? Math.round(v / 1e6) + 'M' : String(Math.round(v));
    };
    return hi === null ? '$' + f(lo) + ' and up' : '$' + f(lo) + ' to $' + f(hi);
  }

  // ------------------------------------------------------------------ the detail view

  function renderDrawer(slug) {
    var r = ROWS.filter(function (x) { return x.slug === slug; })[0];
    var drawer = $('drawer');
    if (!r) { drawer.hidden = true; document.body.classList.remove('is-open'); return; }
    state.open = slug;

    var total = r.base_usd * r.momentum_multiplier * r.patience_multiplier * r.breadth_multiplier *
      r.trust_multiplier * MODEL.pre_token_premium;
    var shownChains = r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' and ' + (r.chains.length - 4) + ' more' : '');
    var steps = r.plan.map(function (s, i) {
      return '<div class="d-step"><span class="d-step-n">' + (i + 1) + '</span><div>' +
        '<div class="d-step-t">' + esc(s.text) + '</div>' +
        '<div class="d-step-m">cost <em>' + esc(s.cost) + '</em> · time <em>' + esc(s.time) + '</em></div>' +
      '</div></div>';
    }).join('');

    $('drawer-body').innerHTML =
      '<div class="d-head">' +
        '<div class="d-rank">RANK ' + r.rank + ' of ' + ROWS.length + '</div>' +
        '<h2 class="d-name">' + esc(r.name) + '</h2>' +
        '<p class="d-meta">' + esc(r.category || 'No category recorded') + ' · ' + esc(shownChains || 'no chain recorded') +
          (r.listed_at ? ' · tracked since ' + esc(r.listed_at) : ' · no listing date') + '</p>' +
        '<div class="d-chips">' +
          '<span class="tag ' + (r.on_watchlist ? 'watch' : 'early') + '">' + (r.on_watchlist ? 'on the watchlist' : 'under the floor') + '</span>' +
          '<span class="tag">' + esc(r.launch_window) + '</span>' +
          '<span class="tag">no token in the record</span>' +
        '</div>' +
      '</div>' +
      '<div class="d-metrics">' +
        metric('Implied value', money(r.implied_value_usd), 'the market pays ' + mult(r.tvl_multiple) + ' per $1 of TVL at this size') +
        metric('TVL', money(r.tvl_usd), r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ', no token recorded') +
        metric('7-day move', pct(r.change_7d, 2), 'as the model read it: ' + r.growth_pct.toFixed(1) + '%') +
        metric('Wait so far', days(r.age_days), r.age_days === null ? 'no date in the record' : 'with no token issued') +
      '</div>' +
      '<h3 class="d-h3">Where the value comes from</h3>' +
      '<div class="d-formula">' +
        line('TVL', money(r.tvl_usd)) +
        line('multiple measured for this band', mult(r.tvl_multiple)) +
        line('base', money(r.base_usd)) +
        line('momentum', mult(r.momentum_multiplier)) +
        line('patience', mult(r.patience_multiplier)) +
        line('breadth', mult(r.breadth_multiplier)) +
        line('trust', mult(r.trust_multiplier)) +
        line('pre-token premium', mult(MODEL.pre_token_premium)) +
        '<div class="total"><span class="k">implied value</span><b>' + money(r.implied_value_usd) + '</b></div>' +
        '<div><span class="k">product before rounding</span><b>' + money(total) + '</b></div>' +
      '</div>' +
      '<h3 class="d-h3">How to farm it</h3>' +
      '<div class="d-plan">' + steps + '</div>' +
      '<div class="d-totals">' +
        '<span class="d-total">capital <b>' + money(r.capital_usd) + '</b></span>' +
        '<span class="d-total">gas <b>' + money(r.gas_usd) + '</b></span>' +
        '<span class="d-total">hold <b>' + r.hold_days + ' days</b></span>' +
        '<span class="d-total">effort <b>' + r.effort_days.toFixed(1) + ' hours</b></span>' +
        '<span class="d-total">return at 6% <b>' + money(r.capital_usd * 0.06 * r.hold_days / 365) + '</b></span>' +
      '</div>';

    drawer.hidden = false;
  }

  function metric(k, v, s) {
    return '<div class="d-metric"><div class="d-metric-k">' + esc(k) + '</div>' +
      '<div class="d-metric-v">' + esc(v) + '</div><div class="d-metric-s">' + esc(s) + '</div></div>';
  }

  function line(k, v) {
    return '<div><span class="k">' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
  }

  // ------------------------------------------------------------------ events

  function rerender() {
    renderFilters();
    renderBoard();
  }

  $('q').addEventListener('input', function (e) {
    state.q = e.target.value.trim().toLowerCase();
    renderBoard();
  });

  $('view-chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-view]');
    if (!b) return;
    state.view = b.getAttribute('data-view');
    Array.prototype.forEach.call(this.children, function (c) { c.classList.toggle('is-on', c === b); });
    document.querySelector('.board-panel').hidden = state.view !== 'board';
    document.querySelector('.live-panel').hidden = state.view !== 'live';
  });

  $('window-chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-window]');
    if (!b) return;
    state.window = b.getAttribute('data-window');
    Array.prototype.forEach.call(this.children, function (c) { c.classList.toggle('is-on', c === b); });
    renderBoard();
  });

  $('category-chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]');
    if (!b) return;
    state.category = b.getAttribute('data-cat');
    rerender();
  });

  $('chain').addEventListener('change', function (e) {
    state.chain = e.target.value;
    renderBoard();
  });

  $('size').addEventListener('change', function (e) {
    state.size = e.target.value;
    renderBoard();
  });

  $('watch').addEventListener('change', function (e) {
    state.watchOnly = e.target.checked;
    renderBoard();
  });

  $('sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    renderBoard();
  });

  $('dir').addEventListener('click', function () {
    state.dir = -state.dir;
    this.textContent = state.dir === 1 ? '↓' : '↑';
    renderBoard();
  });

  $('reset').addEventListener('click', function () {
    state.window = 'all';
    state.category = 'all';
    state.chain = 'all';
    state.size = 'all';
    state.watchOnly = false;
    state.q = '';
    state.sort = 'rank';
    state.dir = 1;
    $('q').value = '';
    $('size').value = 'all';
    $('watch').checked = false;
    $('sort').value = 'rank';
    $('dir').textContent = '↓';
    Array.prototype.forEach.call($('window-chips').children, function (c) {
      c.classList.toggle('is-on', c.getAttribute('data-window') === 'all');
    });
    rerender();
  });

  $('board-head').addEventListener('click', function (e) {
    var th = e.target.closest('th[data-sort]');
    if (!th) return;
    var k = th.getAttribute('data-sort');
    if (state.sort === k) state.dir = -state.dir;
    else { state.sort = k; state.dir = 1; }
    $('sort').value = k;
    $('dir').textContent = state.dir === 1 ? '↓' : '↑';
    renderBoard();
  });

  $('board-body').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    if (state.open === slug) closeDrawer();
    else { renderDrawer(slug); renderBoard(); }
  });

  function closeDrawer() {
    $('drawer').hidden = true;
    state.open = null;
    renderBoard();
  }

  $('drawer-close').addEventListener('click', closeDrawer);

  $('model-toggle').addEventListener('click', function () {
    var knob = $('knobs');
    var open = knob.hidden;
    knob.hidden = !open;
    $('whatif').hidden = !tweaked;
    this.setAttribute('aria-expanded', String(open));
  });

  function onKnob() {
    TWEAK.growthWeight = Number($('k-growth').value);
    TWEAK.horizon = Number($('k-horizon').value);
    TWEAK.scale = Number($('k-scale').value);
    labelKnobs();
    tweaked = TWEAK.growthWeight !== MODEL.growth_weight ||
      TWEAK.horizon !== MODEL.patience_horizon_days || TWEAK.scale !== 1;
    var box = $('whatif');
    box.hidden = !tweaked;
    if (tweaked) {
      // Where the ranking moved: the top five under the reader's constants against the server's rank.
      var ranked = ROWS.map(function (r) { return { r: r, v: revalue(r) }; })
        .sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
      box.textContent = 'what-if: top five become ' + ranked.map(function (x) {
        return x.r.name + ' ' + money(x.v) + ' (was #' + x.r.rank + ')';
      }).join(' · ');
    }
  }

  ['k-growth', 'k-horizon', 'k-scale'].forEach(function (id) {
    $(id).addEventListener('input', onKnob);
  });

  $('knobs-reset').addEventListener('click', function () {
    TWEAK = { growthWeight: MODEL.growth_weight, horizon: MODEL.patience_horizon_days, scale: 1 };
    $('k-growth').value = String(MODEL.growth_weight);
    $('k-horizon').value = String(MODEL.patience_horizon_days);
    $('k-scale').value = '1';
    labelKnobs();
    tweaked = false;
    $('whatif').hidden = true;
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement !== $('q')) {
      e.preventDefault();
      $('q').focus();
      return;
    }
    if (e.key === 'Escape') {
      if (!$('drawer').hidden) closeDrawer();
      else if (document.activeElement === $('q')) $('q').blur();
    }
  });

  // ------------------------------------------------------------------ first paint

  renderHeader();
  renderFilters();
  renderBoard();
  renderLive();
  renderModel();
})();
