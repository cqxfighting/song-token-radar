
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:24px;color:#f4736b">No dataset: data.js did not load.</p>');
    return;
  }
  var ROWS = D.rows, LIVE = D.live, LEDGER = D.ledger, MODEL = D.model, FIT = D.fit, HO = D.holdout;
  var TWEAK = { growthWeight: MODEL.growth_weight, horizon: MODEL.patience_horizon_days, scale: 1 };
  var tweaked = false;
  var state = {
    view: 'board', window: 'all', category: 'all', chain: 'all', size: 'all', ev: 'all',
    watchOnly: false, q: '', sort: 'rank', dir: 1, open: null, ledgerStatus: 'all'
  };
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    var a = Math.abs(v), sign = v < 0 ? '\u2212' : '';
    if (a >= 1e12) return sign + '$' + (a / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return sign + '$' + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
    return sign + '$' + a.toFixed(a < 10 ? 2 : 0);
  }
  function pct(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    var d = digits === undefined ? 2 : digits;
    return (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(d) + '%';
  }
  function mult(v) { return v.toFixed(3) + 'x'; }
  function days(v) {
    if (v === null || v === undefined) return 'no date';
    if (v < 60) return v + 'd';
    if (v < 730) return Math.round(v / 30.4) + 'mo';
    return (v / 365).toFixed(1) + 'y';
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function round(v, p) { var m = Math.pow(10, p); return Math.round(v * m) / m; }
  function shortMoney(v) {
    if (v >= 1e9) return '$' + round(v / 1e9, v >= 1e10 ? 0 : 1) + 'B';
    if (v >= 1e6) return '$' + round(v / 1e6, v >= 1e8 ? 0 : 1) + 'M';
    if (v >= 1e3) return '$' + round(v / 1e3, 0) + 'K';
    return '$' + round(v, 0);
  }
  function fitPredict(tvl) {
    return tvl > 0 ? Math.exp(FIT.intercept + FIT.slope * Math.log(tvl)) : 0;
  }
  function revalue(row) {
    var momentum = 1 + TWEAK.growthWeight * Math.tanh(row.growth_pct / MODEL.growth_scale);
    var age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
    var patience = MODEL.patience_floor + (1 - MODEL.patience_floor) *
      (Math.min(Math.max(age, 0), TWEAK.horizon) / TWEAK.horizon);
    return fitPredict(row.tvl_usd) * TWEAK.scale * momentum * patience *
      row.breadth_multiplier * row.trust_multiplier * MODEL.pre_token_premium;
  }
  function renderHeader() {
    var s = D.stats;
    $('brand-ver').textContent = D.model_version.split(' / ')[0];
    $('rail-meta').innerHTML = 'snapshot <b>' + esc(D.as_of) + '</b><br>' + s.protocols +
      ' protocols over $5M<br>' + s.covered_rows + ' of ' + s.protocols + ' accounted for';
    $('stamp-line').textContent = 'as of ' + D.as_of;
    $('stamp-note').textContent = 'fitted on ' + FIT.n + ' trading protocols, R\u00b2 ' + FIT.r2.toFixed(3);
    $('lede').innerHTML = 'All <b>' + s.protocols + '</b> protocols in the snapshot are accounted for. <b>' + s.rows +
      '</b> record no token and are a launch of their own: each is ranked by the value a token would carry, and each carries the ' +
      'plan to farm it, its cost and its expected value. The other ' + (s.protocols - s.rows) + ' trade already, wrap something ' +
      'that trades, or carry a ticker without a cap, and are listed rather than ranked.';
    var cards = [
      ['Ranked', String(s.rows), s.ranked_watchlist + ' on the watchlist, ' + (s.rows - s.ranked_watchlist) + ' under the floor, none cut'],
      ['Implied value', money(s.total_implied_usd), 'over ' + money(s.total_tvl_usd) + ' of TVL in the board'],
      ['Fitted on', FIT.n + ' pairs', 'ln(mcap) = ' + FIT.intercept.toFixed(2) + ' + ' + FIT.slope.toFixed(2) + ' ln(tvl), R\u00b2 ' + FIT.r2.toFixed(3)],
      ['Hold-out miss', HO.median_miss.toFixed(2) + '\u00d7', 'median error on protocols the fit never saw; ' + HO.baseline_median_miss.toFixed(2) + '\u00d7 for one fixed multiple'],
      ['Median wait', s.median_age_days + ' days', s.overdue_rows + ' rows past 18 months with no token']
    ];
    $('stats').innerHTML = cards.map(function (c) {
      return '<div class="stat"><div class="stat-k">' + esc(c[0]) + '</div><div class="stat-v">' + esc(c[1]) +
        '</div><div class="stat-s">' + esc(c[2]) + '</div></div>';
    }).join('');
    $('foot-model').textContent = 'model ' + D.model_version + ' | fit ln(mcap) = ' + FIT.intercept.toFixed(4) + ' + ' +
      FIT.slope.toFixed(4) + ' ln(tvl), n ' + FIT.n + ', R\u00b2 ' + FIT.r2.toFixed(4) + ', residual sd ' +
      FIT.residual_sd.toFixed(3) + ' | growth weight ' + MODEL.growth_weight + ' scale ' + MODEL.growth_scale +
      ' | patience ' + MODEL.patience_floor + ' over ' + MODEL.patience_horizon_days + 'd | breadth +' + MODEL.breadth_step +
      '/chain to ' + MODEL.breadth_cap + ' | premium ' + MODEL.pre_token_premium + ' | EV pool ' +
      Math.round(MODEL.airdrop_share * 100) + '% of implied, ' + money(MODEL.avg_position_usd) + '/address, ' +
      Math.round(MODEL.forgone_yield_rate * 100) + '% forgone';
    $('rail-foot').innerHTML = 'Rank is the model\'s claim about a token that does not exist. Costs and expected values ' +
      'are estimates at the assumptions above, not quotes. Press <b>/</b> to search, <b>Esc</b> to close the detail view.';
  }
  function renderMethod() {
    var s = D.stats;
    var steps = [
      ['1', 'Account for all ' + s.protocols,
        '<b>' + s.rows + '</b> record no token and launch their own &middot; <b>' + s.trading_rows + '</b> trade already &middot; <b>' +
        s.product_rows + '</b> wrappers, bridges or exchange lines &middot; <b>' + s.ticker_no_cap_rows + '</b> tickers with no cap. ' +
        'Every protocol in the file is in one of those four, and the ledger view lists them.'],
      ['2', 'Fit the value on the market itself',
        'ln(mcap) = <b>' + FIT.intercept.toFixed(3) + '</b> + <b>' + FIT.slope.toFixed(3) + '</b> ln(TVL) by least squares on <b>' +
        FIT.n + '</b> trading protocols, R&sup2; <b>' + FIT.r2.toFixed(3) + '</b>, residual sd <b>' + FIT.residual_sd.toFixed(2) +
        '</b>. Slope under 1, so the multiple falls with size: ' + mult(fitPredict(5e7) / 5e7) + ' at ' + money(5e7) + ', ' +
        mult(fitPredict(1e9) / 1e9) + ' at ' + money(1e9) + '.'],
      ['3', 'Check it on protocols it never saw',
        'Five-fold hold-out: fit on four fifths, predict the fifth. Median miss <b>' + HO.median_miss.toFixed(2) + '&times;</b> against ' +
        '<b>' + HO.baseline_median_miss.toFixed(2) + '&times;</b> for one fixed multiple; <b>' + Math.round(HO.within_2x * 100) +
        '%</b> within 2&times; against ' + Math.round(HO.baseline_within_2x * 100) + '% for the baseline. It beats the naive rule and ' +
        'it is a distribution, not a point: that is why the scatter draws the band.'],
      ['4', 'Price the plan, not just the token',
        'Six steps with a cost and a time each, then the expected value: the airdrop pool over the addresses the TVL implies, less gas ' +
        'and forgone yield. <b>' + s.cheap_breakeven_rows + '</b> of ' + s.rows + ' repay at an airdrop worth 1% of the implied value; ' +
        'the rest need more and say how much.']
    ];
    $('method').innerHTML = steps.map(function (x) {
      return '<div class="m-step"><span class="m-n">' + x[0] + '</span><div><div class="m-t">' + x[1] +
        '</div><p class="m-d">' + x[2] + '</p></div></div>';
    }).join('');
  }
  function renderScatter() {
    var cv = $('scatter');
    var rect = cv.getBoundingClientRect();
    var parentW = cv.parentElement ? cv.parentElement.clientWidth : 0;
    var W = Math.max(560, Math.round(rect.width || parentW || 1100));
    var H = 420;
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px';
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var pad = { l: 62, r: 20, t: 14, b: 38 };
    var plot = { x: pad.l, y: pad.t, w: W - pad.l - pad.r, h: H - pad.t - pad.b };
    var xs = [], ys = [];
    ROWS.forEach(function (r) { xs.push(r.tvl_usd); ys.push(r.implied_value_usd); });
    LIVE.forEach(function (r) { xs.push(r.tvl_usd); ys.push(r.mcap_usd); });
    function q(arr, f) {
      var s = arr.slice().sort(function (a, b) { return a - b; });
      return s[Math.min(s.length - 1, Math.max(0, Math.floor(s.length * f)))];
    }
    var xLo = Math.log10(Math.max(1, q(xs, 0.02)) * 0.7);
    var xHi = Math.log10(Math.max(10, q(xs, 0.98)) * 1.5);
    var yLo = Math.log10(Math.max(1, q(ys, 0.02)) * 0.5);
    var yHi = Math.log10(Math.max(10, q(ys, 0.98)) * 2);
    var X = function (v) { return plot.x + ((Math.log10(Math.max(v, 1)) - xLo) / (xHi - xLo)) * plot.w; };
    var Y = function (v) { return plot.y + plot.h - ((Math.log10(Math.max(v, 1)) - yLo) / (yHi - yLo)) * plot.h; };
    ctx.font = '10px ui-monospace, monospace';
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';
    var xd, yd, gx, gy;
    for (xd = Math.ceil(xLo); xd <= xHi; xd++) {
      gx = X(Math.pow(10, xd));
      ctx.strokeStyle = 'rgba(33,48,63,.85)';
      ctx.beginPath(); ctx.moveTo(gx, plot.y); ctx.lineTo(gx, plot.y + plot.h); ctx.stroke();
      ctx.fillStyle = '#6a7d93'; ctx.textAlign = 'right';
      ctx.fillText(shortMoney(Math.pow(10, xd)), gx - 4, plot.y + plot.h + 13);
    }
    for (yd = Math.ceil(yLo); yd <= yHi; yd++) {
      gy = Y(Math.pow(10, yd));
      ctx.strokeStyle = 'rgba(33,48,63,.85)';
      ctx.beginPath(); ctx.moveTo(plot.x, gy); ctx.lineTo(plot.x + plot.w, gy); ctx.stroke();
      ctx.fillStyle = '#6a7d93'; ctx.textAlign = 'right';
      ctx.fillText(shortMoney(Math.pow(10, yd)), plot.x - 6, gy);
    }
    ctx.fillStyle = '#6a7d93'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('TVL, log scale', plot.x + plot.w / 2, H - 8);
    ctx.save();
    ctx.translate(13, plot.y + plot.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('value, log scale', 0, 0);
    ctx.restore();
    var STEPS = 60, linePts = [], band = [], i, lx, tv, pv, up = Math.exp(FIT.residual_sd), dn = Math.exp(-FIT.residual_sd);
    for (i = 0; i <= STEPS; i++) {
      lx = xLo + ((xHi - xLo) * i) / STEPS;
      tv = Math.pow(10, lx);
      pv = fitPredict(tv);
      linePts.push([X(tv), Y(pv)]);
      band.push([X(tv), Y(pv * up), Y(pv * dn)]);
    }
    ctx.beginPath();
    band.forEach(function (p, j) { if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
    for (i = band.length - 1; i >= 0; i--) ctx.lineTo(band[i][0], band[i][2]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(243,183,74,.13)';
    ctx.fill();
    ctx.beginPath();
    linePts.forEach(function (p, j) { if (j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
    ctx.strokeStyle = '#f3b74a';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    var boxes = [];
    function plot1(tvl, value, colour, radius, alpha, text) {
      var px = X(tvl), py = Y(value);
      if (px < plot.x - 6 || px > plot.x + plot.w + 6 || py < plot.y - 6 || py > plot.y + plot.h + 6) return;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.globalAlpha = 1;
      boxes.push({ x: px, y: py, r: radius + 4, text: text });
    }
    LIVE.forEach(function (r) {
      plot1(r.tvl_usd, r.mcap_usd, '#9aa4ff', 2.5, .5, '<b>' + esc(r.name) + '</b> <span class="t-k">trading</span><br>' +
        '<span class="t-k">TVL</span> ' + money(r.tvl_usd) + '<br><span class="t-k">market cap</span> ' + money(r.mcap_usd) +
        '<br><span class="t-k">multiple</span> ' + mult(r.multiple));
    });
    ROWS.forEach(function (r) {
      plot1(r.tvl_usd, r.implied_value_usd, r.plan.net_usd > 0 ? '#3ddbb6' : '#3f7f92',
        r.rank <= 10 ? 4.2 : 2.9, r.rank <= 10 ? .95 : .72,
        '<b>#' + r.rank + ' ' + esc(r.name) + '</b><br><span class="t-k">TVL</span> ' + money(r.tvl_usd) +
        '<br><span class="t-k">implied</span> ' + money(r.implied_value_usd) + '<br><span class="t-k">multiple</span> ' +
        mult(r.implied_multiple) + '<br><span class="t-k">net EV</span> ' + money(r.plan.net_usd));
    });
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    var placed = [];
    function free(box) {
      return placed.every(function (o) {
        return box.x + box.w + 3 < o.x || o.x + o.w + 3 < box.x || box.y + 12 < o.y || o.y + 12 < box.y;
      });
    }
    ROWS.slice(0, 6).forEach(function (r) {
      var px = X(r.tvl_usd), py = Y(r.implied_value_usd);
      var label = '#' + r.rank + ' ' + r.name.slice(0, 15);
      var w = ctx.measureText(label).width;
      var slots = [[7, -7], [7, 14], [-w - 7, -7], [-w - 7, 14]];
      var spot = null;
      for (var s = 0; s < slots.length && !spot; s++) {
        var bx = px + slots[s][0];
        var by = py + slots[s][1];
        var box = { x: bx, y: by - 10, w: w, h: 12 };
        if (bx < plot.x || bx + w > plot.x + plot.w || !free(box)) continue;
        spot = { x: bx, y: by, box: box };
      }
      if (!spot) return;
      placed.push(spot.box);
      var dx = spot.x > px ? spot.x - 2 : spot.x + w + 2;
      ctx.strokeStyle = 'rgba(233,240,248,.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(dx, spot.y - 3);
      ctx.stroke();
      ctx.fillStyle = 'rgba(233,240,248,.92)';
      ctx.fillText(label, spot.x, spot.y);
    });
    $('chart-sub').innerHTML = 'One dot per protocol: TVL across, value up, both log. <b>' + ROWS.length +
      '</b> teal dots are ranked pre-token protocols (dimmer where the plan\'s EV is under its cost); <b>' + LIVE.length +
      '</b> violet dots trade. The amber line is the fitted law exp(' + FIT.intercept.toFixed(3) + ' + ' +
      FIT.slope.toFixed(3) + ' ln TVL) \u00b1 ' + FIT.residual_sd.toFixed(2) + ' in log space: above the band is priced above ' +
      'what the market pays for its size. Hover any dot.';
    var tip = $('tip');
    cv.onmousemove = function (ev) {
      var b = cv.getBoundingClientRect();
      var mx = ev.clientX - b.left, my = ev.clientY - b.top, best = null, bestD = 1e9;
      boxes.forEach(function (o) {
        var d = Math.hypot(o.x - mx, o.y - my);
        if (d < o.r && d < bestD) { bestD = d; best = o; }
      });
      if (!best) { tip.hidden = true; cv.style.cursor = 'default'; return; }
      tip.innerHTML = best.text;
      tip.hidden = false;
      cv.style.cursor = 'crosshair';
      var tw = tip.offsetWidth, tx = mx + 14;
      if (tx + tw > W - 8) tx = mx - tw - 14;
      tip.style.left = Math.max(4, tx) + 'px';
      tip.style.top = Math.max(4, my - 12) + 'px';
    };
    cv.onmouseleave = function () { tip.hidden = true; };
  }
  function categoryCounts() {
    var seen = {}, out = [];
    ROWS.forEach(function (r) {
      var c = r.category || 'Uncategorised';
      if (!seen[c]) { seen[c] = 0; out.push(c); }
      seen[c]++;
    });
    out.sort(function (a, b) { return seen[b] - seen[a] || (a < b ? -1 : 1); });
    return { list: out, count: seen };
  }
  function chainList() {
    var seen = {}, out = [];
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
    var cats = categoryCounts();
    var chips = ['<button class="chip' + (state.category === 'all' ? ' is-on' : '') +
      '" type="button" data-cat="all">All<span class="n">' + ROWS.length + '</span></button>'];
    cats.list.forEach(function (c) {
      chips.push('<button class="chip' + (state.category === c ? ' is-on' : '') + '" type="button" data-cat="' +
        esc(c) + '">' + esc(c) + '<span class="n">' + cats.count[c] + '</span></button>');
    });
    $('category-chips').innerHTML = chips.join('');
    var cur = state.chain;
    $('chain').innerHTML = '<option value="all">Every chain</option>' + chainList().map(function (c) {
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
    if (state.ev === 'positive' && !(r.plan.net_usd > 0)) return false;
    if (state.ev === 'negative' && r.plan.net_usd > 0) return false;
    if (state.q) {
      var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
      if (hay.indexOf(state.q) === -1) return false;
    }
    return true;
  }
  var SORTS = {
    rank: 'implied value', tvl: 'TVL', growth: 'seven-day move', age: 'time with no token',
    multiple: 'implied multiple', ev: 'net expected value', be: 'break-even airdrop',
    capital: 'capital a plan needs', name: 'name'
  };
  function visible() {
    var rows = ROWS.filter(matches), sign = state.dir;
    var pick = {
      rank: function (r) { return r.rank; },
      tvl: function (r) { return -r.tvl_usd; },
      growth: function (r) { return -(r.change_7d === null ? -1e9 : r.change_7d); },
      age: function (r) { return -(r.age_days === null ? -1 : r.age_days); },
      multiple: function (r) { return -r.implied_multiple; },
      ev: function (r) { return -r.plan.net_usd; },
      be: function (r) { return r.plan.breakeven_share; },
      capital: function (r) { return -(r.plan.gas_usd + r.plan.capital_usd); },
      name: function (r) { return r.name.toLowerCase(); }
    }[state.sort];
    rows.sort(function (a, b) {
      var x = pick(a), y = pick(b);
      if (x < y) return -sign;
      if (x > y) return sign;
      return a.rank - b.rank;
    });
    return rows;
  }
  var COLUMNS = [
    ['#', 'num', 'rank'], ['Protocol', '', 'name'], ['Implied value', 'num', 'rank'], ['TVL', 'num', 'tvl'],
    ['7d', 'num', 'growth'], ['Wait', '', 'age'], ['M / TVL', 'num', 'multiple'], ['EV', 'num', 'ev'],
    ['Breakeven', 'num', 'be'], ['Plan', 'num', 'capital']
  ];
  function renderBoard() {
    $('board-head').innerHTML = '<tr>' + COLUMNS.map(function (c) {
      var arrow = state.sort === c[2] ? '<span class="arrow">' + (state.dir === 1 ? '\u2191' : '\u2193') + '</span>' : '';
      return '<th scope="col" class="' + c[1] + '" data-sort="' + c[2] + '">' + esc(c[0]) + ' ' + arrow + '</th>';
    }).join('') + '</tr>';
    var rows = visible();
    var top = rows.length ? Math.max.apply(null, rows.map(function (r) { return r.implied_value_usd; })) : 1;
    var maxAge = Math.max(1095, Math.max.apply(null, ROWS.map(function (r) { return r.age_days || 0; })));
    $('board-body').innerHTML = rows.map(function (r) {
      var d = r.change_7d;
      var dcls = d === null ? 'flat' : d > 0.5 ? 'up' : d < -0.5 ? 'down' : 'flat';
      var barW = clamp((r.implied_value_usd / top) * 100, 2, 100);
      var ageW = clamp(((r.age_days || 0) / maxAge) * 100, 2, 100);
      var evPos = r.plan.net_usd > 0;
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.open === r.slug ? ' class="is-open"' : '') + '>' +
        '<td class="num"><span class="rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</span></td>' +
        '<td><div class="who"><span class="who-name">' + esc(r.name) + '</span><span class="who-meta">' +
          esc(r.category || 'No category') + ' \u00b7 ' + esc(r.chains.slice(0, 2).join(', ') || 'no chain') +
          '</span><span class="tag ' + (r.on_watchlist ? 'watch' : 'early') + '">' +
          (r.on_watchlist ? 'watchlist' : 'under the floor') + '</span></div></td>' +
        '<td class="num"><div class="value"><span class="value-n">' + money(r.implied_value_usd) +
          '</span><span class="value-bar"><i style="width:' + barW.toFixed(1) + '%"></i></span></div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num"><span class="delta ' + dcls + '">' + pct(d, 1) + '</span></td>' +
        '<td><div class="age"><span class="age-n">' + days(r.age_days) + '</span><span class="age-bar ' +
          r.launch_window + '"><i style="width:' + ageW.toFixed(1) + '%"></i></span></div></td>' +
        '<td class="num">' + mult(r.implied_multiple) + '</td>' +
        '<td class="num"><div class="ev"><span class="ev-n ' + (evPos ? 'pos' : 'neg') + '">' + money(r.plan.net_usd) +
          '</span><span class="ev-s">' + r.plan.ratio.toFixed(2) + '/$</span></div></td>' +
        '<td class="num"><span class="be ' + (r.plan.breakeven_share <= 0.05 ? 'pos' : 'neg') + '">' +
          (r.plan.breakeven_share * 100 < 0.1 ? (r.plan.breakeven_share * 100).toFixed(2) : (r.plan.breakeven_share * 100).toFixed(1)) +
          '%</span></td>' +
        '<td class="num"><span class="plan">' + money(r.plan.capital_usd) + ' \u00b7 ' + r.plan.effort_hours.toFixed(1) +
          'h<small>' + r.plan.hold_days + 'd</small></span></td></tr>';
    }).join('');
    $('board-empty').hidden = rows.length > 0;
    if (rows.length === 0) $('board-empty').textContent = 'No row matches these filters. Reset them to see all ' + ROWS.length + ' rows.';
    $('board-sub').innerHTML = '<b>' + rows.length + '</b> of <b>' + ROWS.length + '</b> rows shown, sorted by <b>' +
      esc(SORTS[state.sort] || state.sort) + '</b>' + (state.dir === -1 ? ' reversed' : '') +
      '. Rank is the model\'s, not the sort\'s. Click a row for its arithmetic and its plan.';
  }
  function renderLive() {
    $('live-body').innerHTML = LIVE.map(function (r) {
      var predicted = fitPredict(r.tvl_usd);
      var gap = predicted / Math.max(r.mcap_usd, 1);
      return '<tr><td class="name">' + esc(r.name) + '</td><td class="num">' + money(r.tvl_usd) +
        '</td><td class="num mono">' + money(r.mcap_usd) + '</td><td class="num mono">' + mult(r.multiple) +
        '</td><td class="num mono">' + money(predicted) + ' <span class="who-meta">' +
        (gap >= 1 ? '\u2191 ' + mult(gap) : '\u2193 ' + mult(1 / gap)) + '</span></td></tr>';
    }).join('');
    $('live-sub').innerHTML = 'The ' + LIVE.length + ' protocols whose token already trades, by market cap. Last column: what the ' +
      'fit predicts for the same TVL, and how far the market ran from it. The fit was measured on these rows.';
  }
  var LEDGER_LABEL = {
    ranked: 'ranked', trading: 'trading now', product: 'wrapper or product', 'ticker-no-cap': 'ticker, no cap'
  };
  function renderLedger() {
    var rows = LEDGER.filter(function (l) {
      if (state.ledgerStatus !== 'all' && l.status !== state.ledgerStatus) return false;
      if (state.q && (l.name + ' ' + (l.category || '')).toLowerCase().indexOf(state.q) === -1) return false;
      return true;
    });
    $('ledger-body').innerHTML = rows.map(function (l) {
      return '<tr><td class="num mono">' + (l.rank === null ? '' : l.rank) + '</td><td class="name">' + esc(l.name) +
        '</td><td class="num">' + money(l.tvl_usd) + '</td><td class="num mono">' +
        (l.mcap_usd === null || l.mcap_usd <= 0 ? '\u2014' : money(l.mcap_usd)) + '</td><td><span class="st st-' +
        l.status + '">' + esc(LEDGER_LABEL[l.status]) + '</span></td></tr>';
    }).join('');
    var s = D.stats;
    $('ledger-sub').innerHTML = 'All <b>' + s.protocols + '</b> protocols, once. <b>' + s.rows + '</b> ranked, <b>' +
      s.trading_rows + '</b> trading, <b>' + s.product_rows + '</b> wrappers or exchange lines, <b>' + s.ticker_no_cap_rows +
      '</b> with a ticker and no cap. <b>' + rows.length + '</b> under this filter.';
  }
  function renderModel() {
    $('cal-note').innerHTML = 'Ordinary least squares on the trading protocols in this same file. A wrapper, a bridge or an exchange ' +
      'line is left out, because its TVL is somebody else\'s supply; a pair past ' + MODEL.fit_multiple_cap + 'x is dropped as dust ' +
      'TVL. That leaves <b>' + FIT.n + '</b> pairs over TVL from ' + money(FIT.min_tvl_usd) + ' to ' + money(FIT.max_tvl_usd) +
      '. The five-fold hold-out above is the honest test: fit on four fifths, predict the fifth, rotate. R\u00b2 of ' + FIT.r2.toFixed(3) +
      ' says TVL explains little of a market cap on its own; the hold-out says the little it does explain still beats a single median multiple.';
    var pts = [
      ['slope', FIT.slope.toFixed(4)], ['intercept', FIT.intercept.toFixed(4)],
      ['pairs', String(FIT.n)], ['R\u00b2', FIT.r2.toFixed(4)], ['residual sd', FIT.residual_sd.toFixed(3)],
      ['one sd band', mult(Math.exp(FIT.residual_sd)) + ' / ' + mult(Math.exp(-FIT.residual_sd))],
      ['hold-out median miss', HO.median_miss.toFixed(2) + '\u00d7'],
      ['hold-out within 2\u00d7', Math.round(HO.within_2x * 100) + '%'],
      ['baseline median miss', HO.baseline_median_miss.toFixed(2) + '\u00d7']
    ];
    $('cal-table').innerHTML = '<thead><tr><th scope="col">Fit</th><th scope="col" class="num">Value</th></tr></thead><tbody>' +
      pts.map(function (p) {
        return '<tr><td>' + esc(p[0]) + '</td><td class="num mono">' + esc(p[1]) + '</td></tr>';
      }).join('') +
      '<tr class="hit"><td>multiple at ' + money(5e7) + ' TVL</td><td class="num mono">' + mult(fitPredict(5e7) / 5e7) + '</td></tr>' +
      '<tr class="hit"><td>multiple at ' + money(1e9) + ' TVL</td><td class="num mono">' + mult(fitPredict(1e9) / 1e9) + '</td></tr>' +
      '</tbody>';
    $('formula').innerHTML =
      '<div><span>ln base</span><b>' + FIT.intercept.toFixed(4) + ' <i>+</i> ' + FIT.slope.toFixed(4) + ' <i>\u00d7</i> ln(tvl_usd)</b></div>' +
      '<div><span>base</span><b>exp(ln base)</b></div>' +
      '<div><span>momentum</span><b>1 <i>+</i> <span class="c">w</span> <i>\u00d7</i> tanh(clamp(7d, \u221260, 150) <i>\u00f7</i> ' + MODEL.growth_scale + ')</b></div>' +
      '<div><span>patience</span><b>' + MODEL.patience_floor + ' <i>+</i> (1 <i>\u2212</i> ' + MODEL.patience_floor + ') <i>\u00d7</i> min(age, ' + MODEL.patience_horizon_days + ') <i>\u00f7</i> ' + MODEL.patience_horizon_days + '</b></div>' +
      '<div><span>breadth</span><b>1 <i>+</i> ' + MODEL.breadth_step + ' <i>\u00d7</i> min(chains <i>\u2212</i> 1, ' + MODEL.breadth_cap + ')</b></div>' +
      '<div><span>trust</span><b>' + MODEL.trust_no_growth + ' no 7d <i>\u00d7</i> ' + MODEL.trust_no_listed_at + ' no date <i>\u00d7</i> ' + MODEL.trust_no_chains + ' no chain</b></div>' +
      '<div><span>implied</span><b>round(base <i>\u00d7</i> momentum <i>\u00d7</i> patience <i>\u00d7</i> breadth <i>\u00d7</i> trust <i>\u00d7</i> ' + MODEL.pre_token_premium + ')</b></div>' +
      '<div><span>EV</span><b>' + Math.round(MODEL.airdrop_share * 100) + '% <i>\u00d7</i> implied <i>\u00f7</i> (tvl <i>\u00f7</i> ' + money(MODEL.avg_position_usd) + ') <i>\u2212</i> gas <i>\u2212</i> ' + Math.round(MODEL.forgone_yield_rate * 100) + '% of capital</b></div>';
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
  function metric(k, v, s) {
    return '<div class="d-metric"><div class="d-metric-k">' + esc(k) + '</div><div class="d-metric-v">' + esc(v) +
      '</div><div class="d-metric-s">' + esc(s) + '</div></div>';
  }
  function line(k, v) {
    return '<div><span class="k">' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
  }
  function renderDrawer(slug) {
    var r = ROWS.filter(function (x) { return x.slug === slug; })[0];
    if (!r) { $('drawer').hidden = true; state.open = null; return; }
    state.open = slug;
    var total = r.base_usd * r.momentum_multiplier * r.patience_multiplier * r.breadth_multiplier *
      r.trust_multiplier * MODEL.pre_token_premium;
    var shown = r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' and ' + (r.chains.length - 4) + ' more' : '');
    var steps = r.steps.map(function (s, i) {
      return '<div class="d-step"><span class="d-step-n">' + (i + 1) + '</span><div><div class="d-step-t">' + esc(s.text) +
        '</div><div class="d-step-m">cost <em>' + esc(s.cost) + '</em> \u00b7 time <em>' + esc(s.time) + '</em></div></div></div>';
    }).join('');
    $('drawer-body').innerHTML =
      '<div class="d-head"><div class="d-rank">RANK ' + r.rank + ' of ' + ROWS.length + '</div>' +
      '<h2 class="d-name">' + esc(r.name) + '</h2>' +
      '<p class="d-meta">' + esc(r.category || 'No category recorded') + ' \u00b7 ' + esc(shown || 'no chain recorded') +
      (r.listed_at ? ' \u00b7 tracked since ' + esc(r.listed_at) : ' \u00b7 no listing date') + '</p>' +
      '<div class="d-chips"><span class="tag ' + (r.on_watchlist ? 'watch' : 'early') + '">' +
      (r.on_watchlist ? 'on the watchlist' : 'under the floor') + '</span><span class="tag">' + esc(r.launch_window) +
      '</span><span class="tag">no token in the record</span></div></div>' +
      '<div class="d-metrics">' +
        metric('Implied value', money(r.implied_value_usd), 'the fit pays ' + mult(r.fit_multiple) + ' per $1 of TVL at this size') +
        metric('Net EV', money(r.plan.net_usd), r.plan.ratio.toFixed(2) + ' per $1 deployed, after ' + money(r.plan.cost_usd) + ' of cost') +
        metric('7-day move', pct(r.change_7d, 2), 'as the model read it: ' + r.growth_pct.toFixed(1) + '%') +
        metric('Break-even airdrop', (r.plan.breakeven_share * 100).toFixed(2) + '%', 'of the implied value, to repay ' + money(r.plan.cost_usd) + ' of cost') +
      '</div>' +
      '<h3 class="d-h3">Where the value comes from</h3><div class="d-formula">' +
        line('TVL', money(r.tvl_usd)) +
        line('fitted multiple at this TVL', mult(r.fit_multiple)) +
        line('base', money(r.base_usd)) +
        line('momentum', mult(r.momentum_multiplier)) +
        line('patience', mult(r.patience_multiplier)) +
        line('breadth', mult(r.breadth_multiplier)) +
        line('trust', mult(r.trust_multiplier)) +
        line('pre-token premium', mult(MODEL.pre_token_premium)) +
        '<div class="total"><span class="k">implied value</span><b>' + money(r.implied_value_usd) + '</b></div>' +
        '<div><span class="k">product before rounding</span><b>' + money(total) + '</b></div>' +
      '</div>' +
      '<h3 class="d-h3">What the plan is worth</h3><div class="d-formula">' +
        line('airdrop pool, ' + Math.round(MODEL.airdrop_share * 100) + '% of implied', money(r.plan.pool_usd)) +
        line('addresses farming, TVL \u00f7 ' + money(MODEL.avg_position_usd), r.plan.addresses.toLocaleString('en-US')) +
        line('gross per address', money(r.plan.gross_usd)) +
        line('gas', '\u2212' + money(r.plan.gas_usd)) +
        line(Math.round(MODEL.forgone_yield_rate * 100) + '% forgone on ' + money(r.plan.capital_usd) + ' for ' + r.plan.hold_days + 'd',
          '\u2212' + money(r.plan.cost_usd - r.plan.gas_usd)) +
        '<div class="total"><span class="k">net at ' + Math.round(MODEL.airdrop_share * 100) + '% airdrop</span><b>' + money(r.plan.net_usd) + '</b></div>' +
        '<div class="total"><span class="k">break-even airdrop share</span><b>' + (r.plan.breakeven_share * 100).toFixed(2) + '%</b></div>' +
        '<div><span class="k">also stated as an implied value of</span><b>' + money(r.plan.breakeven_implied_usd) + '</b></div>' +
      '</div>' +
      '<h3 class="d-h3">How to farm it</h3><div class="d-plan">' + steps + '</div>' +
      '<div class="d-totals"><span class="d-total">capital <b>' + money(r.plan.capital_usd) + '</b></span>' +
        '<span class="d-total">gas <b>' + money(r.plan.gas_usd) + '</b></span>' +
        '<span class="d-total">hold <b>' + r.plan.hold_days + ' days</b></span>' +
        '<span class="d-total">effort <b>' + r.plan.effort_hours.toFixed(1) + ' hours</b></span>' +
        '<span class="d-total">net <b>' + money(r.plan.net_usd) + '</b></span></div>';
    $('drawer').hidden = false;
  }
  function rerender() {
    renderFilters();
    renderBoard();
    renderLedger();
  }
  function setView(view) {
    state.view = view;
    var panels = { board: '.board-panel', live: '.live-panel', ledger: '.ledger-panel' };
    Object.keys(panels).forEach(function (k) {
      var el = document.querySelector(panels[k]);
      if (el) el.hidden = k !== view;
    });
    Array.prototype.forEach.call($('view-chips').children, function (c) {
      c.classList.toggle('is-on', c.getAttribute('data-view') === view);
    });
  }
  function setSort(k) {
    state.sort = k;
    if (SORTS[k]) $('sort').value = k;
    $('dir').textContent = state.dir === 1 ? '\u2193' : '\u2191';
    renderBoard();
  }
  $('q').addEventListener('input', function (e) {
    state.q = e.target.value.trim().toLowerCase();
    renderBoard();
    renderLedger();
  });
  $('view-chips').addEventListener('click', function (e) {
    var b = e.target.closest('[data-view]');
    if (b) setView(b.getAttribute('data-view'));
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
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  $('size').addEventListener('change', function (e) { state.size = e.target.value; renderBoard(); });
  $('ev').addEventListener('change', function (e) { state.ev = e.target.value; renderBoard(); });
  $('watch').addEventListener('change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
  $('ledger-status').addEventListener('change', function (e) { state.ledgerStatus = e.target.value; renderLedger(); });
  $('dir').addEventListener('click', function () {
    state.dir = -state.dir;
    this.textContent = state.dir === 1 ? '\u2193' : '\u2191';
    renderBoard();
  });
  $('reset').addEventListener('click', function () {
    state.window = 'all'; state.category = 'all'; state.chain = 'all'; state.size = 'all';
    state.ev = 'all'; state.watchOnly = false; state.q = ''; state.sort = 'rank'; state.dir = 1;
    state.ledgerStatus = 'all';
    $('q').value = ''; $('size').value = 'all'; $('ev').value = 'all';
    $('watch').checked = false; $('sort').value = 'rank'; $('ledger-status').value = 'all';
    $('dir').textContent = '\u2193';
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
    setSort(k);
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
    $('whatif').hidden = !tweaked;
    if (tweaked) {
      var ranked = ROWS.map(function (r) { return { r: r, v: revalue(r) }; })
        .sort(function (a, b) { return b.v - a.v; }).slice(0, 5);
      $('whatif-note').textContent = 'what-if: top five become ' + ranked.map(function (x) {
        return x.r.name + ' ' + money(x.v) + ' (was #' + x.r.rank + ')';
      }).join(' \u00b7 ');
    }
  }
  ['k-growth', 'k-horizon', 'k-scale'].forEach(function (id) { $(id).addEventListener('input', onKnob); });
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
    if (e.key === '/' && document.activeElement !== $('q')) { e.preventDefault(); $('q').focus(); return; }
    if (e.key === 'Escape') {
      if (!$('drawer').hidden) closeDrawer();
      else if (document.activeElement === $('q')) $('q').blur();
    }
  });
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderScatter, 160);
  });
  renderHeader();
  renderMethod();
  renderFilters();
  renderBoard();
  renderLive();
  renderLedger();
  renderModel();
  requestAnimationFrame(renderScatter);
  setView('board');
})();
