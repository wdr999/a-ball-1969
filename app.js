/* The screens. The game is in game.js, the pools and bracket in tournament.js; this
   file draws them and saves. */
(function () {
  'use strict';

  var DATA = window.ABALL_DATA;
  var KEY = 'a-ball-' + DATA.season;
  var UNDO = KEY + '-before-reset';
  var CARDS = 2;                  // raise it whenever the cards or lineups change
  var TEAMS = DATA.leagues.AL.concat(DATA.leagues.NL);
  DATA.teams = TEAMS;
  var STARTERS = {};              // the cards of the men who start games here
  TEAMS.forEach(function (t) {
    DATA.sides[t].forEach(function (s) { STARTERS[s.starter] = DATA.pitching[s.starter]; });
  });

  var app = document.getElementById('app');
  var sheet = document.getElementById('sheet');
  var view = { name: 'home', tab: 'games', num: null, team: null, group: null };
  var rolling = false;
  var saved = load();
  var state;                      // tournament.js's picture of the saved games

  /* ------------------------------------------------------------ saving */
  // draw: the four pools; done: finished games; live: games under way, as a list of actions
  function random() {
    var box = new Uint32Array(1);
    crypto.getRandomValues(box);
    return box[0] / 4294967296;
  }

  function blank() { return { draw: Tournament.draw(DATA.leagues, random), done: {}, live: {}, cards: CARDS }; }

  // a game under way is its dice, so it only means anything with the cards it was rolled on
  function upToDate(s) {
    if (s.cards !== CARDS) {
      // version 1 played each pair twice: its first 60 games are today's pool games, the rest no longer exist
      if (s.cards === 1) {
        Object.keys(s.done).forEach(function (n) { if (n > Tournament.POOL_GAMES) delete s.done[n]; });
      }
      s.live = {};
      s.cards = CARDS;
    }
    return s;
  }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.draw && s.done && s.live) return upToDate(s);
    } catch (e) { /* start fresh */ }
    var fresh = blank();
    try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch (e) { /* told at the first save */ }
    return fresh;
  }

  function store() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); }
    catch (e) { alert('Could not save the game on this device. Use Backup to keep a copy.'); }
    rebuild();
  }

  // a saved game counts only for the matchup it was played as
  function forGame(entry, g) { return entry && entry.away === g.away && entry.home === g.home ? entry : null; }
  function doneOf(g) { return forGame(saved.done[g.num], g); }
  function liveOf(g) { return forGame(saved.live[g.num], g); }
  function rowsOf(g) { var d = doneOf(g); return d ? d.rows : null; }

  function rebuild() {
    state = Tournament.build(DATA, saved.draw, rowsOf, Stats);
    DATA.games = state.games;
  }

  // the dice of a finished game, small: "S34B21I55..." (I: a swing with the infield in); lower case is a
  // roll made before the count was kept
  function pack(actions) {
    return actions.map(function (a) {
      return (a.i ? 'I' : a.c ? a.t.charAt(0).toUpperCase() : a.t.charAt(0)) + a.d.join('');
    }).join('');
  }

  function unpack(text) {
    var out = [];
    for (var i = 0; i < text.length; i += 3) {
      var letter = text[i].toLowerCase();
      var action = { t: letter === 'b' ? 'bunt' : 'swing', d: [Number(text[i + 1]), Number(text[i + 2])], c: text[i] === letter ? 0 : 1 };
      if (letter === 'i') action.i = 1;                     // a swing with the infield in
      out.push(action);
    }
    return out;
  }

  /* ------------------------------------------------------------ dice */
  function die() {
    var box = new Uint8Array(1);
    do { crypto.getRandomValues(box); } while (box[0] >= 252);
    return box[0] % 6 + 1;
  }

  var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function dieHtml(value, color) {
    var cells = '';
    for (var i = 0; i < 9; i++) {
      cells += '<i' + (value && PIPS[value].indexOf(i) >= 0 ? ' class="on"' : '') + '></i>';
    }
    return '<span class="die ' + color + '" aria-label="' + color + ' ' + (value || '') + '">' + cells + '</span>';
  }

  /* ------------------------------------------------------------ helpers */
  function esc(text) {
    return String(text).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function meta(num) { return state.games.filter(function (g) { return g.num === num; })[0]; }

  function finished() {
    return state.games.filter(rowsOf).map(function (g) {
      return { num: g.num, round: g.round, away: g.away, home: g.home, rows: rowsOf(g) };
    });
  }

  function nextGame() {
    var live = state.games.filter(function (g) { return !rowsOf(g) && liveOf(g); })[0];
    return live || state.games.filter(function (g) { return !rowsOf(g); })[0];
  }

  function chips(attr, list, on) {
    return '<div class="chips">' + list.map(function (x) {
      return '<button data-' + attr + '="' + x[0] + '"' + (on === x[0] ? ' class="active"' : '') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }

  function ordinal(n) { return ['1st', '2nd', '3rd'][n - 1] || n + 'th'; }

  /* ------------------------------------------------------------ home */
  function home() {
    var next = nextGame();
    var pool = state.games.filter(function (g) { return g.stage === 'pool' && rowsOf(g); }).length;
    var where = !state.poolsDone ? pool + ' of ' + Tournament.POOL_GAMES + ' pool games played'
      : state.champion ? 'Tournament over' : 'Elimination rounds';
    var html = '<header><h1>' + DATA.season + ' A-Ball Tournament</h1>' +
      '<p class="sub">APBA official charts &middot; no DH &middot; ' + where + '</p></header>';
    if (state.champion) html += '<p class="champion">' + esc(DATA.names[state.champion]) + ' win the World Series!</p>';
    if (next) {
      html += '<button class="big" data-open="' + next.num + '">' + (liveOf(next) ? 'Resume' : 'Next') + ': Game ' + next.num +
        '<small>' + esc(DATA.names[next.away]) + ' at ' + esc(DATA.names[next.home]) + ' &middot; ' + next.label + '</small></button>';
    }
    html += '<nav>' + tab('games', 'Schedule') + tab('pools', 'Pools') + tab('bracket', 'Bracket') + tab('leaders', 'Leaders') +
      tab('highs', 'Game Highs') + tab('teams', 'Teams') + tab('league', 'Totals') + tab('grades', 'Pitch Grades') + tab('save', 'Save') + '</nav>';
    if (view.tab === 'games') html += schedule();
    else if (view.tab === 'pools') html += poolsPage();
    else if (view.tab === 'bracket') html += bracketPage();
    else if (view.tab === 'leaders') html += leadersPage();
    else if (view.tab === 'highs') html += highsPage();
    else if (view.tab === 'teams') html += teamsPage();
    else if (view.tab === 'league') html += leaguePage();
    else if (view.tab === 'grades') html += gradesPage();
    else html += savePage();
    return html;
  }

  function tab(id, label) {
    return '<button class="tab' + (view.tab === id ? ' active' : '') + '" data-tab="' + id + '">' + label + '</button>';
  }

  function gameLine(g) {
    var rows = rowsOf(g), state_ = '';
    var away = g.away, homeTeam = g.home;
    if (rows) {
      var s = Stats.summary(rows, g.away, g.home);
      away = (s[g.away].dec === 'w' ? '<b>' : '') + g.away + ' ' + s[g.away].R + (s[g.away].dec === 'w' ? '</b>' : '');
      homeTeam = (s[g.home].dec === 'w' ? '<b>' : '') + g.home + ' ' + s[g.home].R + (s[g.home].dec === 'w' ? '</b>' : '');
      state_ = 'Final';
    } else if (liveOf(g)) {
      state_ = 'In progress';
    }
    return '<button class="game" data-open="' + g.num + '"><span class="no">' + g.num + '</span>' +
      '<span class="match">' + away + ' <em>at</em> ' + homeTeam + '</span><span class="state">' + state_ + '</span></button>';
  }

  // the schedule of one pool, or of the elimination rounds
  function schedule() {
    var next = nextGame();
    var group = view.group || (next && next.pool) || (state.poolsDone ? 'P' : 'A');
    var html = chips('group', Tournament.POOLS.map(function (p) { return [p, 'Pool ' + p]; }).concat([['P', 'Playoffs']]), group);
    if (group === 'P') {
      if (!state.poolsDone) return html + '<p class="note">The elimination rounds are set when all ' + Tournament.POOL_GAMES + ' pool games are played.</p>';
      var label = '';
      state.games.filter(function (g) { return g.stage === 'playoff'; }).forEach(function (g) {
        var heading = 'Game ' + g.game + ' &middot; ' + (g.series < 4 ? 'Round 1' : g.series < 6 ? 'League Championships' : 'World Series');
        if (heading !== label) { label = heading; html += '<h3>' + heading + '</h3>'; }
        html += gameLine(g);
      });
      return html;
    }
    var round = 0;
    html += '<p class="note">' + (Tournament.LEAGUE_OF[group] === 'AL' ? 'American' : 'National') + ' League: ' +
      state.pools[group].join(', ') + '</p>';
    state.games.filter(function (g) { return g.pool === group; }).forEach(function (g) {
      if (g.round !== round) { round = g.round; html += '<h3>Round ' + round + '</h3>'; }
      html += gameLine(g);
    });
    return html;
  }

  function poolsPage() {
    return Tournament.POOLS.map(function (p) {
      var started = state.tables[p].some(function (t) { return t.W + t.L; });
      var rows = state.tables[p].map(function (t) {
        var mark = t.status === 'in' ? 'In' : t.status === 'out' ? 'out' :
          !started ? '' : t.magic ? 'M' + t.magic : 'E' + t.elim;
        return '<tr data-team="' + t.team + '" data-to="teams"><td class="l">' + esc(DATA.names[t.team]) + '</td><td>' + t.W + '</td><td>' + t.L +
          '</td><td>' + Stats.avg(t.W, t.W + t.L) + '</td><td>' + (t.GB ? t.GB.toFixed(1) : '-') +
          '</td><td>' + t.RS + '</td><td>' + t.RA + '</td><td class="value">' + mark + '</td></tr>';
      }).join('');
      return '<h3>Pool ' + p + ' &middot; ' + Tournament.LEAGUE_OF[p] + '</h3><table class="box pool"><tr><th class="l">Team</th><th>W</th><th>L</th><th>Pct</th>' +
        '<th>GB</th><th>RS</th><th>RA</th><th></th></tr>' + rows + '</table>';
    }).join('') + '<p class="note">The top two of each pool go on. Ties go to the most runs scored per game, then the fewest ' +
      'allowed, then head-to-head record, then head-to-head run differential.</p>' +
      '<p class="note"><b>In</b>: certain of the top two. <b>out</b>: cannot make it. <b>M</b>, the magic number: wins by the ' +
      'team, plus losses by the best team outside the top two, that put it through. <b>E</b>, the elimination number: ' +
      'losses by the team, plus wins by the second-place team, that put it out.</p>';
  }

  function bracketPage() {
    var started = finished().length > 0;
    var html = state.poolsDone ? '' : '<p class="note">' + (started ? 'As it would be if pool play ended now.' : 'Who meets whom.') +
      ' The leagues do not meet until the World Series.</p>';
    function slot(from, team, entry) {
      var seed = typeof from === 'string' ? from : null;
      if (!team && seed && started) team = state.seeds[seed];
      var name = team ? esc(DATA.names[team.team]) + ' <small>' + team.seed + '</small>'
        : '<em>' + (seed || 'Winner of ' + state.series[from].name) + '</em>';
      var wins = team && entry.teams ? entry.wins[team.team] : '';
      var won = entry.winner && team && entry.winner.team === team.team;
      return '<div class="slot' + (won ? ' won' : '') + '"><span>' + name + '</span><b>' + wins + '</b></div>';
    }
    state.series.forEach(function (entry) {
      var pair = entry.teams;
      html += '<h3>' + entry.name + '</h3><div class="series">' +
        (pair ? pair.map(function (t) { return slot(t.seed, t, entry); }).join('')
          : entry.from.map(function (f) { return slot(f, typeof f === 'string' ? null : state.series[f].winner, entry); }).join('')) +
        entry.games.map(gameLine).join('') + '</div>';
    });
    return html + '<p class="note">Best of three. Games 1 and 3 are at the park of the higher pool finisher; when both finished ' +
      'the same, the better pool record, then runs.</p>';
  }

  // how each pitching grade, strikeout letter and walk letter is doing
  function gradesPage() {
    var found = Stats.pitchingGroups(finished(), STARTERS);
    var season = String(DATA.season);
    function table(title, heads, rows, cells) {
      return '<h3>' + title + '</h3><table class="box"><tr><th class="l">Grade</th>' +
        ['Pitchers'].concat(heads).map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' +
        rows.map(function (g) {
          return '<tr><td class="l"><b>' + (g.key || 'none') + '</b></td><td>' + g.pitchers + '</td>' +
            cells(g).map(function (c, i, all) { return '<td' + (i === all.length - 2 ? ' class="now"' : '') + '>' + c + '</td>'; }).join('') +
            '</tr>';
        }).join('') + '</table>';
    }
    return table('Pitching by grade', ['W-L', 'IP', 'ERA', season], found.grade, function (g) {
      return [g.W + '-' + g.L, Stats.innings(g.IP), Stats.era(g.ER, g.IP), Stats.era(g.realER, g.IP)];
    }) + table('Strikeout grades', ['IP', 'SO', 'K/9', season], found.strikeout, function (g) {
      return [Stats.innings(g.IP), g.SO, Stats.era(g.SO, g.IP), Stats.era(g.realSO, g.IP)];
    }) + table('Walk grades', ['IP', 'BB', 'W/9', season], found.walk, function (g) {
      return [Stats.innings(g.IP), g.BB, Stats.era(g.BB, g.IP), Stats.era(g.realBB, g.IP)];
    }) + '<p class="note">The four starters of each team; every starter goes the distance. <b>' + season + '</b> is what the same ' +
      'pitchers did that season, weighted by the innings they have pitched here. The strikeout and walk grades are the letters ' +
      'on the card; <b>none</b> means no letter.</p>';
  }

  function playerName(id) { return (DATA.batting[id] || DATA.pitching[id]).name; }

  function leadersPage() {
    var all = Stats.leaders(finished(), TEAMS.length);
    function table(title, list, show, kind) {
      var rows = list.map(function (x) {
        return '<tr data-card="' + (kind || 'bat') + ':' + x.id + '"><td class="l">' + esc(playerName(x.id)) + '</td><td>' + x.team +
          '</td><td class="value">' + show(x) + '</td></tr>';
      }).join('');
      return '<h3>' + title + '</h3><table class="box">' + (rows || '<tr><td class="l">None yet</td></tr>') + '</table>';
    }
    var plain = function (x) { return x.value; };
    var rate = function (x) { return Stats.avg(x.value, 1); };
    return '<h2>Batting</h2>' +
      table('Batting average', all.BA, rate) +
      table('OPS', all.OPS, rate) +
      table('Hits', all.H, plain) +
      table('Total bases', all.TB, plain) +
      table('Home runs', all.HR, plain) +
      table('Runs batted in', all.RBI, plain) +
      table('Runs produced', all.RP, plain) +
      table('Stolen bases', all.SB, plain) +
      table('Hitting streak', all.STREAK, function (x) { return x.value + ' G' + (x.active ? ' (active)' : ''); }) +
      '<h2>Pitching</h2>' +
      table('Earned run average', all.ERA, function (x) { return x.value.toFixed(2); }, 'pit') +
      table('Wins', all.W, function (x) { return x.value + '-' + x.losses; }, 'pit') +
      table('Strikeouts', all.K, plain, 'pit') +
      table('Shutouts', all.SHO, plain, 'pit') +
      '<p class="note">Batting average and OPS need ' + Math.ceil(all.minAB - 1e-9) + ' at-bats; ERA needs ' +
      Math.ceil(all.minIP - 1e-9) + ' innings. Tap a player to see the card.</p>';
  }

  function highsPage() {
    var all = Stats.gameHighs(finished());
    function table(title, list) {
      var rows = list.map(function (x) {
        var who = x.id ? esc(playerName(x.id)) + ' <small>' + x.team + '</small>' : esc(DATA.names[x.team]);
        return '<tr data-open="' + x.num + '"><td class="l">' + who + '</td><td class="value">' + x.value +
          '</td><td><small>vs ' + x.opp + ', game ' + x.num + '</small></td></tr>';
      }).join('');
      return '<h3>' + title + '</h3><table class="box highs">' + (rows || '<tr><td class="l">None yet</td></tr>') + '</table>';
    }
    return '<h2>Batting</h2>' +
      table('Runs scored', all.R) +
      table('Hits', all.H) +
      table('Home runs', all.HR) +
      table('Grand slams (most recent)', all.slams) +
      table('Runs batted in', all.RBI) +
      table('Runs produced', all.RP) +
      table('Cycles (most recent)', all.cycles) +
      table('Strikeouts', all.batterSO) +
      '<h2>Team</h2>' +
      table('Runs', all.teamR) +
      table('Hits', all.teamH) +
      '<h2>Pitching</h2>' +
      table('Strikeouts', all.pitcherSO) +
      table('Strikeouts in a row', all.pitcherRun) +
      table('Home runs allowed', all.pitcherHR) +
      table('Walks allowed', all.pitcherBB) +
      table('One-hitters and no-hitters (hits)', all.fewHits) +
      '<p class="note">Extra-inning games count only for grand slams and cycles. Tap a line to see that box score.</p>';
  }

  // every pitcher of the team, with the card each one has
  function staffTable(team) {
    return '<h3>Pitching staff</h3><table class="box staff"><tr><th class="l">Pitcher</th><th>Grade</th><th>W-L</th><th>ERA</th><th>IP</th></tr>' +
      DATA.staff[team].map(function (id) {
        var p = DATA.pitching[id], c = DATA.batting[id];
        var mark = c && c.regressed ? ' &dagger;' : '';
        if (!p) return '<tr data-card="bat:' + id + '"><td class="l">' + esc(c.name) + mark + '</td><td colspan="4">no decision, not graded</td></tr>';
        return '<tr data-card="pit:' + id + '"><td class="l">' + esc(p.name) + mark + '</td><td><span class="grade">' + gradeText(p) + '</span></td><td>' +
          p.stats.W + '-' + p.stats.L + '</td><td>' + p.stats.ERA.toFixed(2) + '</td><td>' + Math.floor(p.stats.IP) + '</td></tr>';
      }).join('') + '</table><p class="note">' + DATA.season + ' figures. Each pitcher has an individual hitting card. &dagger; fewer than ' +
      DATA.minPA + ' plate appearances, so the hitting card is topped up with the team&rsquo;s pitchers&rsquo; batting.</p>';
  }

  function teamsPage() {
    var names = {};
    Object.keys(DATA.batting).forEach(function (id) { names[id] = DATA.batting[id].name; });
    Object.keys(DATA.pitching).forEach(function (id) { names[id] = DATA.pitching[id].name; });
    var stats = Stats.teamStats(finished(), TEAMS, names);
    var html = chips('team', [['', 'All teams']].concat(TEAMS.slice().sort().map(function (t) { return [t, t]; })), view.team || '');

    function table(first, headers, rows) {
      return '<div class="scroll"><table class="wide"><tr><th class="l">' + first + '</th>' +
        headers.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' + rows.map(function (r) {
          return '<tr' + (r.attr || '') + '><td class="l">' + r.name + '</td>' +
            r.cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
        }).join('') + '</table></div>';
    }

    if (!view.team) {
      var line = function (key) {
        return stats.teams.map(function (t) { return { name: t.team, attr: ' data-team="' + t.team + '"', cells: t[key] }; });
      };
      return html + '<h3>Team batting</h3>' + table('Team', stats.hitHeaders, line('hitTotal')) +
        '<h3>Team pitching</h3>' + table('Team', stats.pitchHeaders, line('pitchTotal')) +
        '<p class="note">Teams are in order of wins less losses. Slide a table sideways for more. Tap a team to see its players.</p>';
    }

    var t = stats.teams.filter(function (x) { return x.team === view.team; })[0];
    var pool = Tournament.POOLS.filter(function (p) { return state.pools[p].indexOf(view.team) >= 0; })[0];
    var place = state.tables[pool].map(function (x) { return x.team; }).indexOf(view.team) + 1;
    html += '<h2>' + esc(DATA.names[t.team]) + ' <small>' + t.W + '-' + t.L + ' &middot; Pool ' + pool +
      (t.W + t.L ? ', ' + ordinal(place) : '') + '</small></h2>';
    function players(list, kind, total) {
      return list.map(function (p) {
        return { name: esc(names[p.id]), attr: ' data-card="' + kind + ':' + p.id + '"', cells: p.cells };
      }).concat({ name: 'Team', attr: ' class="total"', cells: total });
    }
    if (t.hitting.length) {
      html += '<h3>Hitting</h3>' + table('Player', stats.hitHeaders, players(t.hitting, 'bat', t.hitTotal)) +
        '<h3>Pitching</h3>' + table('Player', stats.pitchHeaders, players(t.pitching, 'pit', t.pitchTotal));
    }
    return html + staffTable(view.team);
  }

  function leaguePage() {
    var all = Stats.league(finished());
    if (!all.games) return '<p class="note">No games played yet.</p>';
    function rates(list) {
      return '<div class="rates">' + list.map(function (r) { return '<div><small>' + r[0] + '</small><b>' + r[1] + '</b></div>'; }).join('') + '</div>';
    }
    function counts(list) {
      return '<table class="box totals"><tr><th class="l"></th><th>Total</th><th>Per game</th></tr>' + list.map(function (r) {
        return '<tr><td class="l">' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>';
      }).join('') + '</table>';
    }
    return '<p class="note">All teams together, ' + all.games + (all.games === 1 ? ' game' : ' games') +
      '. &ldquo;Per game&rdquo; means for one team in one game.</p>' +
      '<h3>Batting</h3>' + rates(all.batting.rates) + counts(all.batting.counts) +
      '<h3>Pitching and fielding</h3>' + rates(all.pitching.rates) + counts(all.pitching.counts) +
      '<h3>Games</h3><table class="box totals">' + all.results.map(function (r) {
        return '<tr><td class="l">' + r[0] + '</td><td>' + r[1] + '</td></tr>';
      }).join('') + '</table>';
  }

  function savePage() {
    var n = Object.keys(saved.done).length;
    return '<p>' + n + ' finished game' + (n === 1 ? '' : 's') + '. Games are kept on this device only.</p>' +
      '<button class="plain" data-do="backup">Save a backup file</button>' +
      '<button class="plain" data-do="restore">Restore from a backup file</button>' +
      '<input type="file" id="file" accept=".json,application/json" hidden>' +
      '<h3>Start over</h3>' +
      '<button class="plain danger" data-do="reset">Reset and draw new pools</button>' +
      (localStorage.getItem(UNDO) ? '<button class="plain" data-do="unreset">Undo the last reset</button>' : '') +
      '<p class="note">Reset clears every result and draws the four pools again.</p>' +
      '<p class="note credit">Player statistics: Lahman Baseball Database (CC BY-SA 3.0). The information used here was ' +
      'obtained free of charge from and is copyrighted by Retrosheet (www.retrosheet.org).</p>';
  }

  /* ------------------------------------------------------------ starting over */
  function reset() {
    if (!confirm('Reset the tournament?\n\nEvery result is cleared and new pools are drawn.')) return;
    try { localStorage.setItem(UNDO, JSON.stringify(saved)); }
    catch (e) { alert('Could not keep a copy for Undo, so nothing was reset.'); return; }
    saved = blank();
    store();
    view.tab = 'pools';
    view.group = view.team = null;
    goHome();
  }

  function unreset() {
    if (!confirm('Undo the last reset?\n\nThe pools and results from before it come back. Anything played since is thrown away.')) return;
    try {
      var before = JSON.parse(localStorage.getItem(UNDO));
      saved = upToDate({ draw: before.draw, done: before.done, live: before.live, cards: before.cards });
    } catch (e) { alert('There is nothing to undo.'); return; }
    localStorage.removeItem(UNDO);
    store();
    view.tab = 'games';
    goHome();
  }

  // throw a game away, with any elimination games that followed from it
  function erase(num, question) {
    var after = Tournament.dependents(num).filter(function (n) { return saved.done[n] || saved.live[n]; });
    if (!confirm(question + (after.length ? '\n\nThis also clears ' + after.length +
      ' elimination game' + (after.length === 1 ? '' : 's') + ' that followed from it.' : ''))) return false;
    [num].concat(after).forEach(function (n) { delete saved.done[n]; delete saved.live[n]; });
    store();
    return true;
  }

  /* ------------------------------------------------------------ pre-game and box score */
  function title(g) { return 'Game ' + g.num + ' &middot; ' + g.label; }

  function preview(g) {
    var t = Stats.totals(finished());
    var html = topBar(title(g));
    if (g.stage === 'playoff') {
      var entry = state.series[g.series];
      html += '<p class="note">Best of three: ' + entry.teams.map(function (x) {
        return esc(DATA.names[x.team]) + ' ' + entry.wins[x.team];
      }).join(', ') + '.</p>';
    }
    [g.away, g.home].forEach(function (team, i) {
      var side = g.teams[team];
      html += '<h2>' + esc(DATA.names[team]) + ' <small>' + (i ? 'home' : 'visitors') + '</small></h2><table class="box">';
      side.lineup.forEach(function (entry, n) {
        var c = DATA.batting[entry[0]], s = t.batting[entry[0]] || { H: 0, AB: 0, HR: 0, RBI: 0 };
        var right = '<td>' + Stats.avg(s.H, s.AB) + '</td><td>' + (s.HR || 0) + ' HR</td>';
        var name = esc(c.name) + speedMark(c);
        if (entry[1] === 'P') {
          var p = DATA.pitching[entry[0]], pt = t.pitching[entry[0]];
          name += ' <span class="grade">' + gradeText(p) + '</span>';
          right = '<td>' + (pt ? pt.W + '-' + pt.L : '0-0') + '</td><td>' + (pt ? Stats.era(pt.ER, pt.IP) : '-') + '</td>';
        }
        html += '<tr data-card="' + (entry[1] === 'P' ? 'pit:' : 'bat:') + entry[0] + '"><td>' + (n + 1) + '</td><td class="l">' + name +
          '</td><td>' + entry[1] + '</td>' + right + '</tr>';
      });
      html += '</table>';
    });
    return html + '<p class="note">Figures are this tournament to date; the pitcher&rsquo;s are W-L and ERA. Tap a player to see the card.</p>' +
      '<div class="bar"><button class="swing" data-do="play">Play ball</button></div>';
  }

  function speedMark(card) {
    return card.speed ? ' <span class="' + (card.speed === 'F' ? 'fast' : 'slow') + '">' + card.speed + '</span>' : '';
  }

  function gradeText(p) { return p.grade + (p.letters ? ' ' + p.letters : ''); }

  function boxScore(g, rows, line, noLine) {
    var sum = Stats.summary(rows, g.away, g.home);
    var html = noLine ? '' : lineScore(g, line, sum);
    [g.away, g.home].forEach(function (team) {
      var other = team === g.away ? g.home : g.away;
      html += '<h2>' + esc(DATA.names[team]) + '</h2><table class="box"><tr><th class="l">Batter</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>SO</th></tr>';
      var total = { AB: 0, R: 0, H: 0, RBI: 0, BB: 0, SO: 0 };
      var extras = { '2B': [], '3B': [], HR: [], SB: [], HBP: [] };
      rows.filter(function (r) { return r.team === team && r.pos !== 'SP'; }).forEach(function (r) {
        var s = Stats.parseLog(r.log), c = DATA.batting[r.id];
        html += '<tr><td class="l">' + esc(c.name) + ' <small>' + r.pos + '</small></td>';
        Object.keys(total).forEach(function (k) { total[k] += s[k]; html += '<td>' + s[k] + '</td>'; });
        html += '</tr>';
        Object.keys(extras).forEach(function (k) {
          if (s[k]) extras[k].push(c.last + (s[k] > 1 ? ' ' + s[k] : ''));
        });
      });
      html += '<tr class="total"><td class="l">Totals</td>' +
        Object.keys(total).map(function (k) { return '<td>' + total[k] + '</td>'; }).join('') + '</tr></table>';
      var notes = Object.keys(extras).filter(function (k) { return extras[k].length; })
        .map(function (k) { return '<b>' + k + '</b> ' + extras[k].map(esc).join(', '); });
      if (notes.length) html += '<p class="note">' + notes.join(' &middot; ') + '</p>';

      var sp = rows.filter(function (r) { return r.team === team && r.pos === 'SP'; })[0];
      var against = { H: 0, BB: 0, SO: 0, R: 0 };
      rows.filter(function (r) { return r.team === other && r.pos !== 'SP'; }).forEach(function (r) {
        var s = Stats.parseLog(r.log);
        Object.keys(against).forEach(function (k) { against[k] += s[k]; });
      });
      html += '<table class="box"><tr><th class="l">Pitcher</th><th>IP</th><th>H</th><th>R</th><th>ER</th><th>BB</th><th>SO</th></tr>' +
        '<tr><td class="l">' + esc(DATA.pitching[sp.id].name) + ' <small>' + String(sp.dec).toUpperCase() + '</small></td><td>' +
        Stats.innings(sp.ip) + '</td><td>' + against.H + '</td><td>' + against.R + '</td><td>' + sp.er + '</td><td>' +
        against.BB + '</td><td>' + against.SO + '</td></tr></table>';
    });
    return html;
  }

  // line: {away: [runs by inning], home: [...]}
  function lineScore(g, line, sum, current) {
    var innings = line ? Math.max(9, line.away.length) : 0;
    var head = '<tr><th class="l"></th>';
    for (var i = 1; i <= innings; i++) head += '<th' + (current && current.inning === i ? ' class="now"' : '') + '>' + i + '</th>';
    head += '<th>R</th><th>H</th><th>E</th></tr>';
    var body = [['away', g.away], ['home', g.home]].map(function (pair) {
      var row = '<tr><td class="l">' + pair[1] + '</td>';
      for (var i = 0; i < innings; i++) {
        var v = line[pair[0]][i];
        row += '<td>' + (v === undefined ? (current ? '' : 'x') : v) + '</td>';
      }
      var s = sum[pair[1]];
      return row + '<td class="rhe">' + s.R + '</td><td>' + s.H + '</td><td>' + s.E + '</td></tr>';
    }).join('');
    return '<table class="line">' + head + body + '</table>';
  }

  function topBar(heading, menu) {
    return '<div class="top"><button data-do="home">&lsaquo; Back</button><span>' + heading + '</span>' +
      (menu || '<span class="pad"></span>') + '</div>';
  }

  /* ------------------------------------------------------------ the game */
  var current = null;                      // the game.js object on screen
  var infield = false;                     // the infield is in for the man now batting
  // the plate appearance just ended, kept on screen until Next: its card, chart result
  // and the situation it left
  var held = null;

  function open(num) {
    var g = meta(num);
    if (!g) return goHome();
    view.name = 'game';
    view.num = num;
    current = null;
    held = null;
    infield = false;
    var live = liveOf(g);
    if (!rowsOf(g) && live) {
      try { current = Game.replay(DATA, num, live.actions); }
      catch (e) {
        alert('This saved game could not be read, so it starts over.');
        delete saved.live[num];
        store();
      }
    }
    render();
    window.scrollTo(0, 0);
  }

  // play by play is not saved: it comes back from the game's dice
  function playsOf(g) {
    var done = doneOf(g);
    if (!done.acts) return null;
    try {
      var again = Game.replay(DATA, g.num, unpack(done.acts));
      return JSON.stringify(Game.resultRows(again)) === JSON.stringify(done.rows) ? again.plays : null;
    } catch (e) { return null; }
  }

  function gameScreen() {
    var g = meta(view.num);
    if (current) return playScreen(g);
    var rows = rowsOf(g);
    if (!rows) return preview(g);
    var plays = playsOf(g);
    var html = topBar(title(g), '<button data-do="replay">Replay</button>');
    html += boxScore(g, rows, doneOf(g).line);
    var next = nextGame();
    if (next) html += '<button class="plain" data-open="' + next.num + '">Next: Game ' + next.num + ', ' + next.away + ' at ' + next.home + '</button>';
    if (plays) html += '<h3>Play by play</h3>' + playList(plays);
    return html;
  }

  function playList(plays) {
    return '<ol class="plays">' + plays.slice().reverse().map(function (p) {
      return '<li class="' + p.kind + '">' + esc(p.text) + '</li>';
    }).join('') + '</ol>';
  }

  function sums(game) {
    var sum = {};
    game.sides.forEach(function (s) { sum[s.team] = { R: s.runs, H: s.hits, E: s.errors }; });
    return sum;
  }

  function lines(game) { return { away: game.sides[0].line.slice(), home: game.sides[1].line.slice() }; }

  function playScreen(g) {
    var G = current;
    var html = topBar(title(g), '<button data-do="restart">Restart</button>');
    if (G.over && !held) {
      html += lineScore(g, lines(G), sums(G), null) + '<div id="roll">' + rollHtml(G.last) + '</div>' +
        '<div class="bar">' + buttons(G) + '</div>' + boxScore(g, Game.resultRows(G), null, true);
      return html + '<h3>Play by play</h3>' + playList(G.plays);
    }
    var at = held || { inning: G.inning, half: G.half, outs: G.outs, bases: G.bases, batter: G.batter().id };
    var side = G.sides[at.half], field = G.sides[1 - at.half];
    var batter = side.lineup.filter(function (b) { return b.id === at.batter; })[0], pitcher = field.pitcher;
    var last = G.last && G.last.batter === at.batter ? G.last : null;
    var t = Stats.totals(finished().filter(function (x) { return x.num !== g.num; }));
    var bs = t.batting[batter.id] || { H: 0, AB: 0, HR: 0 };
    var ps = t.pitching[pitcher.id];
    var today = Stats.parseLog(batter.log);
    // the pitcher's record and ERA with today's earned runs and outs counted in
    var ip = (ps ? ps.IP : 0) + pitcher.s.outs / 3;
    var er = (ps ? ps.ER : 0) + pitcher.s.ER + (at.half === G.half ? G.earned() : 0);
    var line = (ps ? ps.W + '-' + ps.L : '0-0') + (ip ? ', ' + Stats.era(er, ip) + ' ERA' : '');
    // one colour for the visitors and one for the home team, so they swap each half inning
    var batSide = at.half ? 'home' : 'away', pitSide = at.half ? 'away' : 'home';

    html += lineScore(g, lines(G), sums(G), G.over ? null : { inning: at.inning });
    html += '<div class="situation">' + diamond(at) +
      '<div class="count"><div class="when"><span class="pitchcount">' +
      (held || G.over ? '' : 'Count <b>' + G.balls + '-' + G.strikes + '</b>') +
      '</span><span class="inning">' + (at.half ? '&#9660;' : '&#9650;') + ' ' + at.inning + '</span></div>' +
      '<div class="outs">' + [0, 1, 2].map(function (i) { return '<i' + (at.outs > i ? ' class="on"' : '') + '></i>'; }).join('') +
      '<span>' + at.outs + ' out</span></div><button class="boxbtn" data-do="box">Box Score</button></div></div>';
    html += '<button class="mound ' + pitSide + '" data-card="pit:' + pitcher.id + '"><small>' + field.team + ' pitching</small> <b><span class="nm">' +
      esc(pitcher.card.name) + '</span><span class="grade">' + gradeText(pitcher.card) + '</span></b><span>' + line + ' &middot; ' +
      pitcher.s.SO + ' SO</span></button>';

    // the batter: his day and his record, then the comments on him (hitting streak, league leads,
    // cycle watch and so on). After the roll they count what he has just done.
    var notes = Stats.hitterNotes(finished().filter(function (x) { return x.num < g.num; }),
      batter.id, batter.log, TEAMS.length, batter.pos === 'P').slice(0, 2);
    html += '<button class="atbat ' + batSide + '" data-card="bat:' + batter.id + '"><span class="who"><small>' + side.team +
      ' batting</small> <b><span class="nm">' + esc(batter.card.name) + '</span>' + speedMark(batter.card) + '</b><span>' + today.H + ' for ' + today.AB +
      ' today &middot; ' + Stats.avg(bs.H + today.H, bs.AB + today.AB) + ', ' + (bs.HR + today.HR) + ' HR</span></span>' +
      notes.map(function (n) { return '<span class="buzz">' + esc(n) + '</span>'; }).join('') + '</button>';

    // the batter's card, with the chart result laid over its top half
    html += '<div class="stage ' + batSide + '" ' + (held ? 'data-do="next"' : 'data-card="bat:' + batter.id + '"') + '>' +
      printedCard(batter.card, batter.id) +
      '<div class="chartcard" data-do="peek"' + (last ? '' : ' hidden') + '>' + (last ? chartHtml(last) : '') + '</div></div>';

    html += '<div class="strip ' + batSide + (last ? '' : ' quiet') + '">' + (last ? [last.text, last.note] : []).filter(Boolean)
      .map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('') + '</div>';
    html += '<div class="bar">' + buttons(G) + '</div>';
    html += '<h3>Play by play</h3>' + playList(G.plays);
    return html;
  }

  // the dice, the card's entry for them, and what the chart makes of it
  function chartHtml(last) {
    return '<div class="dice">' + last.dice.map(function (v, i) { return dieHtml(v, COLORS[i]); }).join('') +
      '<span class="entry"><i>' + last.roll + '-</i><b>' + esc(last.face) + '</b></span>' +
      (last.first ? '<small>column 2</small>' : '') + '</div>' +
      '<p class="result">' + esc(last.label) + '</p>' +
      (last.chart ? '<p class="from">' + (last.bunt ? 'Bunt chart' : last.infield ? 'Infield in, chart' : 'Chart') + ' ' + last.number + ': ' + esc(last.chart) + '</p>' : '');
  }

  function diamond(G) {
    var spots = [[78, 50], [50, 22], [22, 50]];
    var svg = '<svg viewBox="0 0 100 84" class="diamond" role="img" aria-label="bases">' +
      '<path d="M50 78 L78 50 L50 22 L22 50 Z" class="path"/>';
    spots.forEach(function (s, i) {
      svg += '<rect x="' + (s[0] - 9) + '" y="' + (s[1] - 9) + '" width="18" height="18" transform="rotate(45 ' + s[0] + ' ' + s[1] +
        ')" class="base' + (G.bases[i] ? ' on' : '') + '"/>';
    });
    svg += '</svg>';
    var names = G.bases.map(function (r, i) {
      return r ? '<li><b>' + ['1st', '2nd', '3rd'][i] + '</b><span class="nm">' + esc(r.batter.card.last) + '</span>' + speedMark(r.batter.card) + '</li>' : '';
    }).join('');
    return svg + '<ul class="runners">' + (names || '<li>Bases empty</li>') + '</ul>';
  }

  var COLORS = ['red', 'white'];

  function rollHtml(last) {
    if (!last) return '<div class="dice">' + dieHtml(0, 'red') + dieHtml(0, 'white') + '</div><p class="result">Play ball!</p>';
    var dice = last.dice.map(function (v, i) { return dieHtml(v, COLORS[i]); }).join('');
    return '<div class="dice">' + dice + '<span class="entry"><i>' + last.roll + '-</i><b>' + esc(last.face) + '</b></span>' +
      (last.first ? '<small>column 2</small>' : '') + '</div>' +
      '<p class="result">' + esc(last.label) + '</p>' +
      (last.chart ? '<p class="from">' + (last.bunt ? 'Bunt chart' : last.infield ? 'Infield in, chart' : 'Chart') + ' ' + last.number + ': ' + esc(last.chart) + '</p>' : '') +
      (last.note ? '<p class="flag">' + esc(last.note) + '</p>' : '') +
      (last.text ? '<p class="said">' + esc(last.text) + '</p>' : '');
  }

  function buttons(G) {
    if (held) {
      var label = G.over ? 'Final<small>See the box score</small>'
        : (G.half !== held.half ? 'Next half inning' : 'Next batter') + '<small>' + esc(G.batter().card.name) + '</small>';
      return '<button class="swing extra" data-do="next">' + label + '</button>';
    }
    if (G.over) {
      var next = nextGame();
      return (next ? '<button class="swing" data-open="' + next.num + '">Next game</button>' : '') +
        '<button class="bunt" data-do="home">Back</button>';
    }
    if (G.column2) return '<button class="swing extra" data-act="swing">Roll Column 2</button>';
    var field = G.canInfield() ? '<button class="infield' + (infield ? ' on' : '') + '" data-do="infield" aria-pressed="' +
      infield + '">' + infieldLabel() + '</button>' : '';
    return field + '<button class="bunt" data-act="bunt"' + (G.canBunt() ? '' : ' disabled') + '>Bunt</button>' +
      '<button class="swing" data-act="swing">Swing Away</button>';
  }

  function infieldLabel() { return 'Infield<br>' + (infield ? 'In' : 'Back'); }

  function act(type) {
    if (rolling || !current) return;
    var G = current, g = G.meta, num = g.num;
    var half = G.half, inning = G.inning, batter = G.batter().id, second = !!G.column2;
    var action = G.roll(type, die, infield);
    // a new batter or a new half: hold this one on screen
    var same = G.half === half;
    held = G.over || !same || G.batter().id !== batter
      ? { inning: inning, half: half, batter: batter, outs: same ? G.outs : 3, bases: same ? G.bases : [null, null, null] }
      : null;
    // the infield goes back for the next man, and once nobody is on third
    if (!same || G.batter().id !== batter || !G.canInfield()) infield = false;
    // saved before the dice stop tumbling, so a roll can't be taken back
    var live = forGame(saved.live[num], g) || (saved.live[num] = { away: g.away, home: g.home, actions: [] });
    live.actions.push(action);
    if (G.over) {
      saved.done[num] = { away: g.away, home: g.home, rows: Game.resultRows(G), line: lines(G), acts: pack(live.actions) };
      delete saved.live[num];
    }
    store();

    rolling = true;
    app.querySelectorAll('.bar button').forEach(function (b) { b.disabled = true; });
    var chart = app.querySelector('.chartcard');
    if (chart) {
      chart.hidden = false;
      chart.classList.remove('faded', 'low');
      chart.innerHTML = '<div class="dice">' + dieHtml(die(), 'red') + dieHtml(die(), 'white') + '</div>';
      // the last mark goes, except the 0 that sent us to column 2
      if (!second) app.querySelectorAll('.stage b.hit').forEach(function (b) { b.classList.remove('hit'); });
    }
    var ticks = 0;
    var timer = setInterval(function () {
      Array.prototype.forEach.call(app.querySelectorAll('#roll .die, .chartcard .die'), function (el) {
        el.outerHTML = dieHtml(die(), el.classList[1]);
      });
      if (++ticks >= 6) {
        clearInterval(timer);
        rolling = false;
        render();
      }
    }, 60);
  }

  // the box score so far, over the game, so Close goes straight back to the next roll
  function showBox() {
    var G = current, g = G.meta;
    var rows = Game.resultRows(G);
    // earned runs are charged when a half inning ends, so add this half's to the man pitching
    var earned = G.earned();
    rows.forEach(function (r) {
      if (r.pos === 'SP' && r.team === G.fld().team) r.er += earned;
    });
    sheet.innerHTML = '<div class="panel"><h3>Box score &middot; ' + (G.half ? 'bottom' : 'top') + ' of inning ' + G.inning + '</h3>' +
      lineScore(g, lines(G), sums(G), { inning: G.inning }) + boxScore(g, rows, null, true) +
      '<button class="plain" data-do="close">Back to the game</button></div>';
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }

  /* ------------------------------------------------------------ cards */
  var LETTERS = {
    K: 'strikes out many more', X: 'strikes out more', Y: 'strikes out somewhat more', R: 'strikes out fewer',
    W: 'walks more', Z: 'walks fewer'
  };

  // the 36 results as apba-web prints them: "dice- column 1 - column 2", reading down three columns
  function rollsHtml(card, hit1, hit2) {
    var html = '';
    for (var i = 0; i < 36; i++) {
      var dice = '' + (Math.floor(i / 6) + 1) + (i % 6 + 1);
      html += '<div><i>' + dice + '-</i><b' + (hit1 === dice ? ' class="hit"' : '') + '>' + (card.faces ? card.faces[i] : '-') + '</b>' +
        (card.col2 ? '<b class="c2' + (hit2 === dice ? ' hit' : '') + '">' + card.col2[i] + '</b>' : '') + '</div>';
    }
    return '<div class="rolls' + (card.col2 ? ' two' : '') + '">' + html + '</div>';
  }

  // apba-web's printable card: the top comes from its card page (data.js), the results are added here
  function printedCard(card, id) {
    var last = current && current.last && current.last.batter === id ? current.last : null;
    var rolls = rollsHtml(card, last && (last.first || last.roll), last && last.first ? last.roll : null);
    return card.print.replace('class="card"', 'class="pcard"').replace(/<\/div>$/, rolls + '</div>');
  }

  function counts(faces) {
    var count = {};
    faces.forEach(function (f) { count[f] = (count[f] || 0) + 1; });
    return Object.keys(count).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); })
      .map(function (f) { return [f, count[f]]; });
  }

  // what this man's numbers would do right now
  function chartNow(card) {
    var G = current;
    if (!G || G.over) return '';
    var sit = Number(G.bases.map(function (r, i) { return r ? i + 1 : ''; }).join('') || 0);
    var speeds = G.bases.filter(Boolean).map(function (r) { return r.batter.card.speed || '-'; }).join('');
    var pitcher = G.fld().pitcher.card;

    function table(faces, second) {
      return '<table class="now">' + counts(faces).map(function (pair) {
        var f = pair[0], text, safe = false;
        if (!second && f === '0' && card.col2) text = 'Roll again and read column 2';
        else {
          var number = second && DATA.reassign[sit + '|' + f] || f;
          var grade = second && (f === '7' || f === '8') ? 'D' : pitcher.grade;
          var found = Game.chartResult(DATA, sit, parseInt(number, 10), grade, G.outs, speeds, pitcher.ratings);
          safe = ['HR', '3B', '2B', '1B'].indexOf(found.result[0]) >= 0;
          text = (number !== f ? 'Use the ' + number + ': ' : '') + found.text;
        }
        return '<tr' + (safe ? ' class="safe"' : '') + '><td>' + f + '</td><td>&times;' + pair[1] + '</td><td class="l">' +
          esc(text) + '</td></tr>';
      }).join('') + '</table>';
    }

    var on = G.bases.map(function (r, i) { return r ? ['1st', '2nd', '3rd'][i] : ''; }).filter(Boolean).join(' and ');
    return '<p><b>THE CHART NOW</b> ' + (on ? 'runner on ' + on : 'bases empty') + ', ' + G.outs + ' out, against ' +
      esc(pitcher.name) + ' (' + gradeText(pitcher) + ')</p>' + table(card.faces, false) +
      (card.col2 ? '<p><b>COLUMN 2</b> after a 0. A 7 or 8 here is read as against a Grade D pitcher.</p>' + table(card.col2, true) : '') +
      '<p class="from">The chart wording; the notes in it for outs, speed and pitcher letters are applied for you.</p>';
  }

  function showCard(ref) {
    var parts = ref.split(':'), kind = parts[0], id = parts[1];
    var card = kind === 'bat' ? DATA.batting[id] : DATA.pitching[id];
    var body = '';
    if (kind === 'bat') {
      if (card.regressed) {
        body = '<p class="from">Fewer than ' + DATA.minPA + ' plate appearances in ' + DATA.season +
          ', so this hitting card is topped up with the batting of the team&rsquo;s pitchers as a group.</p>';
      }
      body += chartNow(card);
    } else {
      var letters = card.ratings.split('').filter(function (l) { return LETTERS[l]; });
      body = letters.length ? letters.map(function (l) {
        return '<p><span class="switch">' + l + '</span> ' + LETTERS[l] + ' batters</p>';
      }).join('') : '<p>No pitching letters.</p>';
    }
    sheet.innerHTML = '<div class="card ' + kind + '">' + printedCard(card, kind === 'bat' ? id : null) + body +
      '<button class="plain" data-do="close">Close</button></div>';
    sheet.hidden = false;
    sheet.scrollTop = 0;
  }

  /* ------------------------------------------------------------ backup */
  function backup() {
    var name = KEY + '-backup.json';
    var text = JSON.stringify({ app: KEY, draw: saved.draw, done: saved.done, live: saved.live, cards: CARDS });
    var file = new File([text], name, { type: 'application/json' });
    // on a phone the share sheet can put the file in Files or send it; some browsers
    // offer to share and then refuse this kind of file, so download instead
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function (e) {
        if (e.name !== 'AbortError') download(file, name);        // AbortError: closed by the player
      });
      return;
    }
    download(file, name);
  }

  function download(file, name) {
    var link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  function restore(file) {
    file.text().then(function (text) {
      var s = JSON.parse(text);
      if (s.app !== KEY || !s.draw || !s.done || !s.live) throw new Error('not a backup');
      if (!confirm('Replace the tournament saved on this device with the backup?')) return;
      saved = upToDate({ draw: s.draw, done: s.done, live: s.live, cards: s.cards });
      store();
      render();
    }).catch(function () { alert('That is not a backup file from this app.'); });
  }

  /* ------------------------------------------------------------ events */
  function render() {
    app.innerHTML = view.name === 'home' ? home() : gameScreen();
    uncover();
  }

  // long chart wording on a small screen: if the box would hide the number rolled, it goes to the foot of the card
  function uncover() {
    var chart = app.querySelector('.chartcard:not([hidden])');
    if (!chart) return;
    var foot = chart.getBoundingClientRect().bottom;
    var hidden = Array.prototype.some.call(app.querySelectorAll('.stage b.hit'), function (b) {
      return b.parentNode.getBoundingClientRect().top < foot - 2;
    });
    if (hidden) chart.classList.add('low');
  }

  function goHome() {
    view.name = 'home';
    current = null;
    render();
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (event) {
    var el = event.target.closest('[data-do],[data-act],[data-open],[data-tab],[data-card],[data-team],[data-group]');
    if (event.target === sheet) { sheet.hidden = true; return; }
    if (!el) return;
    var what = el.getAttribute('data-do');
    if (el.hasAttribute('data-act')) return act(el.getAttribute('data-act'));
    if (what === 'close') { sheet.hidden = true; return; }
    if (rolling) return;
    if (el.hasAttribute('data-open')) return open(Number(el.getAttribute('data-open')));
    if (el.hasAttribute('data-tab')) { view.tab = el.getAttribute('data-tab'); view.group = null; return render(); }
    if (el.hasAttribute('data-group')) { view.group = el.getAttribute('data-group'); return render(); }
    if (el.hasAttribute('data-team')) {
      view.team = el.getAttribute('data-team') || null;
      view.tab = el.getAttribute('data-to') || view.tab;
      return render();
    }
    if (el.hasAttribute('data-card')) return showCard(el.getAttribute('data-card'));
    if (what === 'home') return goHome();
    if (what === 'box') return showBox();
    if (what === 'infield') {                                  // just the button: the screen stays put
      infield = !infield;
      el.classList.toggle('on', infield);
      el.setAttribute('aria-pressed', String(infield));
      el.innerHTML = infieldLabel();
      return;
    }
    if (what === 'peek') { el.classList.toggle('faded'); return; }
    if (what === 'next') { held = null; render(); window.scrollTo(0, 0); return; }
    if (what === 'play') { current = Game.create(DATA, view.num); held = null; render(); window.scrollTo(0, 0); return; }
    if (what === 'restart') {
      if (erase(view.num, 'Throw away this game and start it over?')) open(view.num);
      return;
    }
    if (what === 'replay') {
      if (erase(view.num, 'Erase this result and play the game again?')) open(view.num);
      return;
    }
    if (what === 'reset') return reset();
    if (what === 'unreset') return unreset();
    if (what === 'backup') return backup();
    if (what === 'restore') return document.getElementById('file').click();
  });

  document.addEventListener('change', function (event) {
    if (event.target.id === 'file' && event.target.files[0]) restore(event.target.files[0]);
  });

  rebuild();
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
})();
