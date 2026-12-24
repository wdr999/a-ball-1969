/* The tournament: two American League pools and two National League pools of six,
   each pair meeting once, then the top two of each pool in best-of-3 series. The leagues do
   not meet until the final.

   draw = Tournament.draw(data.leagues, random)         random() in [0, 1)
   state = Tournament.build(data, draw, rowsOf, Stats)

   rowsOf(game) gives a finished game's scorebook rows, or null. state.games is every
   game that can be listed now, in playing order, in the form game.js wants. */
(function (root) {
  'use strict';

  var POOLS = ['A', 'B', 'C', 'D'];
  var LEAGUE_OF = { A: 'AL', B: 'AL', C: 'NL', D: 'NL' };
  var POOL_ROUNDS = 5, POOL_GAMES = 60;

  function shuffle(list, random) {
    var out = list.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var swap = out[i]; out[i] = out[j]; out[j] = swap;
    }
    return out;
  }

  function draw(leagues, random) {
    var al = shuffle(leagues.AL, random), nl = shuffle(leagues.NL, random);
    return { A: al.slice(0, 6), B: al.slice(6), C: nl.slice(0, 6), D: nl.slice(6) };
  }

  // circle method, each pair once: [[away, home], ...] per round; three of the six get 3 home games, three get 2
  function roundRobin(teams) {
    var n = teams.length, order = teams.map(function (t, i) { return i; }), rounds = [];
    for (var r = 0; r < n - 1; r++) {
      var games = [];
      for (var i = 0; i < n / 2; i++) {
        var a = order[i], b = order[n - 1 - i];
        var swap = i === 0 ? r % 2 === 1 : i % 2 === 1;
        games.push(swap ? [teams[a], teams[b]] : [teams[b], teams[a]]);
      }
      rounds.push(games);
      order = [order[0], order[n - 1]].concat(order.slice(1, n - 1));
    }
    return rounds;
  }

  /* the team's lineup and starter for its game number `index` (0-4 pool, 5 on in the playoffs) */
  function side(data, team, index) {
    var s = data.sides[team][index];
    return { lineup: s.lineup.concat([[s.starter, 'P']]), starter: s.starter };
  }

  function game(data, fields, awayIndex, homeIndex) {
    fields.teams = {};
    fields.teams[fields.away] = side(data, fields.away, awayIndex);
    fields.teams[fields.home] = side(data, fields.home, homeIndex);
    return fields;
  }

  function poolGames(data, pools) {
    var rounds = {}, games = [], count = {};
    POOLS.forEach(function (p) { rounds[p] = roundRobin(pools[p]); });
    for (var r = 0; r < POOL_ROUNDS; r++) {
      POOLS.forEach(function (p) {
        rounds[p][r].forEach(function (pair) {
          var away = pair[0], home = pair[1];
          games.push(game(data, { num: games.length + 1, stage: 'pool', pool: p, round: r + 1, away: away, home: home,
            label: 'Pool ' + p + ', Round ' + (r + 1) }, count[away] || 0, count[home] || 0));
          count[away] = (count[away] || 0) + 1;
          count[home] = (count[home] || 0) + 1;
        });
      });
    }
    return games;
  }

  /* The seven series: 0-3 first round, 4-5 league finals, 6 the final. */
  var SERIES = [
    { name: 'AL Round 1', from: ['A1', 'B2'] }, { name: 'AL Round 1', from: ['B1', 'A2'] },
    { name: 'NL Round 1', from: ['C1', 'D2'] }, { name: 'NL Round 1', from: ['D1', 'C2'] },
    { name: 'AL Championship', from: [0, 1] }, { name: 'NL Championship', from: [2, 3] },
    { name: 'World Series', from: [4, 5] }
  ];

  // game numbers: every series' first game comes before anybody's second
  function number(series, g) {
    if (series < 4) return POOL_GAMES + 1 + g * 4 + series;
    if (series < 6) return POOL_GAMES + 13 + g * 2 + (series - 4);
    return POOL_GAMES + 19 + g;
  }

  // home field: better pool finish, then pool record, runs scored a game, runs allowed a game
  function better(a, b) {
    var per = function (x, n) { return x / (n || 1); };
    return a.place - b.place || b.PCT - a.PCT || per(b.RS, b.W + b.L) - per(a.RS, a.W + a.L) ||
      per(a.RA, a.W + a.L) - per(b.RA, b.W + b.L) || a.order - b.order;
  }

  var TIE_BREAKS = ['runs scored', 'runs allowed', 'head-to-head record', 'head-to-head run differential'];

  // [teams with the highest value(t)], [the next], ... keeping the order within each
  function split(group, value) {
    var sorted = group.slice().sort(function (a, b) { return value(b) - value(a); }), parts = [];
    sorted.forEach(function (t, i) {
      if (i && value(t) === value(sorted[i - 1])) parts[parts.length - 1].push(t); else parts.push([t]);
    });
    return parts;
  }

  /* Teams level on wins and losses: most runs scored a game, then fewest allowed. If still
     level, the games among themselves: by record, then by run differential. Whenever one of
     these separates some of them, those still level go through the list again.
     A team's tieBreak says what put it ahead of the next one down. */
  function breakTies(table, done, Stats) {
    function rank(group) {
      if (group.length < 2) return group;
      var among = {};
      group.forEach(function (t) { among[t.team] = { record: 0, runs: 0 }; });
      done.forEach(function (g) {
        if (!among[g.away] || !among[g.home]) return;
        var s = Stats.summary(g.rows, g.away, g.home);
        [[g.away, g.home], [g.home, g.away]].forEach(function (pair) {
          among[pair[0]].record += s[pair[0]].dec === 'w' ? 1 : -1;
          among[pair[0]].runs += s[pair[0]].R - s[pair[1]].R;
        });
      });
      var tests = [
        function (t) { return t.RS / (t.W + t.L || 1); },
        function (t) { return -t.RA / (t.W + t.L || 1); },
        function (t) { return among[t.team].record; },
        function (t) { return among[t.team].runs; }
      ];
      for (var i = 0; i < tests.length; i++) {
        var parts = split(group, tests[i]);
        if (parts.length === 1) continue;
        return parts.reduce(function (out, part, k) {
          var ranked = rank(part);
          if (k < parts.length - 1) ranked[ranked.length - 1].tieBreak = TIE_BREAKS[i];
          return out.concat(ranked);
        }, []);
      }
      return group;
    }
    return split(table, function (t) { return t.W - t.L; }).reduce(function (out, level) {
      return out.concat(rank(level));
    }, []);
  }

  /* Which teams are through or out, found by trying every way the games left in the pool can
     come out. Between level records: two teams that have finished stay in the table's order;
     one that still has games is ahead of a finished one if it has already outscored it (runs
     only go up, one at least for each further win); otherwise it is open.
     status: 'in' certain of the top two, 'out' certain to miss it.
     The numbers are worked the usual way, from wins and losses alone:
     magic (the two now holding a place): this team's wins plus losses by the best of the
     others' other rivals that would put it through;
     elim (the rest): this team's losses plus wins by the second-best rival that would put it out. */
  function marks(table, left) {
    var index = {}, toPlay = table.map(function () { return 0; });
    var wins = table.map(function (t) { return t.W; });
    table.forEach(function (t, i) { index[t.team] = i; });
    var games = left.map(function (g) {
      var pair = [index[g.away], index[g.home]];
      pair.forEach(function (i) { toPlay[i]++; });
      return pair;
    });
    var safe = table.map(function () { return true; }), gone = table.map(function () { return true; });
    var open = 2 * table.length;                  // flags not yet disproved
    // between level records: 1 if b is sure to be above a, -1 if sure to be below, 0 if open
    function above(a, b) {
      var order = b < a ? 1 : -1;
      if (!games.length) return order;
      var x = table[a], y = table[b];
      if (!toPlay[a] && !toPlay[b]) return x.RS !== y.RS || x.RA !== y.RA ? order : 0;
      if (!toPlay[a]) return y.RS + wins[b] - y.W > x.RS ? 1 : 0;
      if (!toPlay[b]) return x.RS + wins[a] - x.W > y.RS ? -1 : 0;
      return 0;
    }
    function finish() {
      table.forEach(function (t, i) {
        var may = 0, sure = 0;                    // how many may finish above it, and must
        for (var j = 0; j < table.length; j++) {
          if (j === i) continue;
          if (wins[j] > wins[i]) { may++; sure++; }
          else if (wins[j] === wins[i]) {
            var rank = above(i, j);
            if (rank >= 0) may++;
            if (rank > 0) sure++;
          }
        }
        if (safe[i] && may >= 2) { safe[i] = false; open--; }
        if (gone[i] && sure < 2) { gone[i] = false; open--; }
      });
    }
    (function play(k) {
      if (!open) return;
      if (k === games.length) return finish();
      games[k].forEach(function (winner) { wins[winner]++; play(k + 1); wins[winner]--; });
    })(0);

    table.forEach(function (t, place) {
      var others = table.filter(function (o) { return o !== t; });
      t.status = safe[place] ? 'in' : gone[place] ? 'out' : '';
      if (t.status) return;
      if (place < 2) {
        others.sort(function (a, b) { return a.L - b.L; });
        t.magic = POOL_ROUNDS + 1 - t.W - others[1].L;
      } else {
        others.sort(function (a, b) { return b.W - a.W; });
        t.elim = POOL_ROUNDS + 1 - t.L - others[1].W;
      }
    });
  }

  function build(data, pools, rowsOf, Stats) {
    var games = poolGames(data, pools);
    var rows = {};
    games.forEach(function (g) { rows[g.num] = rowsOf(g); });
    var poolsDone = games.every(function (g) { return rows[g.num]; });

    var tables = {}, seeds = {};
    POOLS.forEach(function (p, poolIndex) {
      var mine = games.filter(function (g) { return g.pool === p; });
      var done = mine.filter(function (g) { return rows[g.num]; }).map(function (g) {
        return { num: g.num, away: g.away, home: g.home, rows: rows[g.num] };
      });
      var table = breakTies(Stats.standings(pools[p], done), done, Stats);
      marks(table, mine.filter(function (g) { return !rows[g.num]; }));
      tables[p] = table;
      table.slice(0, 2).forEach(function (t, place) {
        seeds[p + (place + 1)] = { team: t.team, seed: p + (place + 1), place: place + 1, W: t.W, L: t.L, PCT: t.PCT,
          RS: t.RS, RA: t.RA, order: poolIndex };
      });
    });

    var series = [], played = {};           // played: playoff games each team has had
    SERIES.forEach(function (def, s) {
      var entry = { index: s, name: def.name, from: def.from, teams: null, wins: {}, winner: null, games: [] };
      series.push(entry);
      var two = def.from.map(function (f) {
        if (typeof f === 'string') return poolsDone ? seeds[f] : null;
        return series[f].winner;
      });
      if (!two[0] || !two[1]) return;
      two = two.slice().sort(better);             // two[0] has home field: games 1 and 3
      entry.teams = two;
      two.forEach(function (t) { entry.wins[t.team] = 0; });
      var before = two.map(function (t) { return played[t.team] || 0; });
      for (var g = 0; g < 3; g++) {
        var homeAt = g === 1 ? 1 : 0, awayAt = 1 - homeAt;
        var one = game(data, { num: number(s, g), stage: 'playoff', series: s, game: g + 1, round: def.name,
          away: two[awayAt].team, home: two[homeAt].team, label: def.name + ', Game ' + (g + 1) },
        POOL_ROUNDS + before[awayAt] + g, POOL_ROUNDS + before[homeAt] + g);
        games.push(one);
        entry.games.push(one);
        rows[one.num] = rowsOf(one);
        if (!rows[one.num]) break;
        rows[one.num].forEach(function (r) { if (r.pos === 'SP' && r.dec === 'w') entry.wins[r.team]++; });
        two.forEach(function (t) { played[t.team] = before[two.indexOf(t)] + g + 1; });
        var won = two.filter(function (t) { return entry.wins[t.team] === 2; })[0];
        if (won) { entry.winner = won; break; }
      }
    });

    games.sort(function (a, b) { return a.num - b.num; });
    return {
      games: games, pools: pools, tables: tables, series: series, seeds: seeds, poolsDone: poolsDone,
      champion: series[6].winner ? series[6].winner.team : null,
      rows: rows
    };
  }

  /* Game numbers whose results depend on game `num`: they go if it is played again. */
  function dependents(num) {
    var out = [], s, g;
    if (num <= POOL_GAMES) {
      for (s = 0; s < 7; s++) for (g = 0; g < 3; g++) out.push(number(s, g));
      return out;
    }
    for (s = 0; s < 7; s++) {
      for (g = 0; g < 3; g++) {
        if (number(s, g) !== num) continue;
        var later = g + 1;
        while (later < 3) out.push(number(s, later++));
        var next = s < 4 ? [4 + Math.floor(s / 2), 6] : s < 6 ? [6] : [];
        next.forEach(function (n) { for (var k = 0; k < 3; k++) out.push(number(n, k)); });
      }
    }
    return out;
  }

  var api = { draw: draw, build: build, dependents: dependents, roundRobin: roundRobin, POOLS: POOLS,
              LEAGUE_OF: LEAGUE_OF, POOL_GAMES: POOL_GAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tournament = api;
})(this);
