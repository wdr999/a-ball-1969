/* Standings, box scores and season totals, all worked from the scorebook rows
   (the same letters as the DataEntry sheet). */
(function (root) {
  'use strict';

  function count(log, chars) {
    var n = 0;
    for (var i = 0; i < log.length; i++) if (chars.indexOf(log[i]) >= 0) n++;
    return n;
  }

  function parseLog(log) {
    log = log || '';
    return {
      PA: count(log, 'o1234kedtfwah'), AB: count(log, 'o1234kedtf'), H: count(log, '1234'),
      '2B': count(log, '2'), '3B': count(log, '3'), HR: count(log, '4'),
      BB: count(log, 'w'), HBP: count(log, 'h'), SO: count(log, 'k'), E: count(log, 'e'),
      SB: count(log, 's'), RBI: count(log, 'b'), R: count(log, 'r')
    };
  }

  function add(total, more) {
    Object.keys(more).forEach(function (k) { total[k] = (total[k] || 0) + more[k]; });
    return total;
  }

  /* One finished game: team totals. E is the errors the team committed. */
  function summary(rows, away, home) {
    var teams = {};
    [away, home].forEach(function (t) { teams[t] = { R: 0, H: 0, E: 0, dec: '' }; });
    rows.forEach(function (row) {
      var other = row.team === away ? home : away;
      if (row.pos === 'SP') { teams[row.team].dec = row.dec; return; }
      var s = parseLog(row.log);
      teams[row.team].R += s.R;
      teams[row.team].H += s.H;
      teams[other].E += s.E;
    });
    return teams;
  }

  function standings(teams, finished, schedule) {
    var table = {};
    teams.forEach(function (t) { table[t] = { team: t, W: 0, L: 0, RS: 0, RA: 0 }; });
    finished.forEach(function (game) {
      var s = summary(game.rows, game.away, game.home);
      [[game.away, game.home], [game.home, game.away]].forEach(function (pair) {
        var t = table[pair[0]];
        if (s[pair[0]].dec === 'w') t.W++; else t.L++;
        t.RS += s[pair[0]].R;
        t.RA += s[pair[1]].R;
      });
    });
    var list = teams.map(function (t) { return table[t]; });
    var pct = function (t) { return t.W + t.L ? t.W / (t.W + t.L) : 0; };
    var perGame = function (t, runs) { return t.W + t.L ? runs / (t.W + t.L) : 0; };
    // wins less losses; ties go to most runs scored a game, then fewest allowed
    list.sort(function (a, b) {
      return (b.W - b.L) - (a.W - a.L) || perGame(b, b.RS) - perGame(a, a.RS) || perGame(a, a.RA) - perGame(b, b.RA);
    });
    var lead = Math.max.apply(null, list.map(function (t) { return t.W - t.L; }));
    list.forEach(function (t) { t.PCT = pct(t); t.GB = (lead - (t.W - t.L)) / 2; });
    if (schedule && finished.length) {
      list[0].magic = magicNumber(list, schedule);
      markEliminated(list, schedule);
    }
    return list;
  }

  function seasonGames(schedule, team) {
    return schedule.filter(function (g) { return g.away === team || g.home === team; }).length;
  }

  /* out: the team can no longer finish first. Another already has more wins than it can reach,
     or both it and a team above it are through. */
  function markEliminated(list, schedule) {
    var through = function (t) { return t.W + t.L === seasonGames(schedule, t.team); };
    list.forEach(function (t, place) {
      t.out = list.some(function (other, above) {
        if (other === t) return false;
        return seasonGames(schedule, t.team) - t.L < other.W || (above < place && through(t) && through(other));
      });
    });
  }

  /* Wins by the first-place team plus losses by a rival still needed to finish ahead
     of every other team; 0 once it has clinched. */
  function magicNumber(list, schedule) {
    var season = function (t) { return seasonGames(schedule, t.team); };
    var first = list[0], games = season(first);
    return list.slice(1).reduce(function (most, t) {
      // when both are through, the order above has already settled it
      if (games === first.W + first.L && season(t) === t.W + t.L) return most;
      return Math.max(most, games + 1 - first.W - t.L);
    }, 0);
  }

  /* Pitching in this app by the card's grade, strikeout letters and walk letters.
     Every game is complete, so what the other side's batters did is the starter's
     line. real... is what the same men did that season, weighted by the innings they
     have pitched here. */
  function pitchingGroups(finished, cards) {
    var here = {};
    finished.forEach(function (game) {
      game.rows.forEach(function (p) {
        if (p.pos !== 'SP') return;
        var a = here[p.id] || (here[p.id] = { W: 0, L: 0, IP: 0, ER: 0, SO: 0, BB: 0 });
        if (p.dec === 'w') a.W++; else a.L++;
        a.IP += p.ip || 0;
        a.ER += p.er || 0;
        game.rows.forEach(function (row) {
          if (row.pos === 'SP' || row.team === p.team) return;
          var s = parseLog(row.log);
          a.SO += s.SO;
          a.BB += s.BB;
        });
      });
    });

    function group(keyOf) {
      var found = {};
      Object.keys(cards).forEach(function (id) {
        var card = cards[id], key = keyOf(card);
        var g = found[key] || (found[key] = { key: key, pitchers: 0, W: 0, L: 0, IP: 0, ER: 0, SO: 0, BB: 0,
          realER: 0, realSO: 0, realBB: 0, season: { IP: 0, SO: 0, BB: 0 } });
        var real = card.stats, a = here[id];
        g.pitchers++;
        add(g.season, { IP: real.IP, SO: real.SO, BB: real.BB });
        if (!a) return;
        add(g, a);
        if (real.IP) {
          g.realER += real.ERA * a.IP / 9;
          g.realSO += real.SO / real.IP * a.IP;
          g.realBB += real.BB / real.IP * a.IP;
        }
      });
      return found;
    }

    function sorted(found, rate) {
      return Object.keys(found).map(function (k) { return found[k]; })
        .sort(function (a, b) { return rate(a.season) - rate(b.season); });
    }

    var grade = group(function (c) { return c.grade; });
    return {
      grade: ['A', 'B', 'C', 'D'].map(function (k) {
        return grade[k] || { key: k, pitchers: 0, W: 0, L: 0, IP: 0, ER: 0, SO: 0, BB: 0, realER: 0 };
      }),
      // most strikeouts first, fewest walks first, going by what these pitchers really did
      strikeout: sorted(group(function (c) { return c.letters.replace(/[^KRXY]/g, ''); }),
        function (s) { return -s.SO / s.IP; }),
      walk: sorted(group(function (c) { return c.letters.replace(/[^WZ]/g, ''); }),
        function (s) { return s.BB / s.IP; })
    };
  }

  function totals(finished) {
    var batting = {}, pitching = {};
    finished.forEach(function (game) {
      game.rows.forEach(function (row) {
        if (row.pos === 'SP') {
          var p = pitching[row.id] || (pitching[row.id] = { W: 0, L: 0, IP: 0, ER: 0 });
          if (row.dec === 'w') p.W++; else p.L++;
          p.IP += row.ip || 0;
          p.ER += row.er || 0;
        } else {
          add(batting[row.id] || (batting[row.id] = {}), parseLog(row.log));
        }
      });
    });
    return { batting: batting, pitching: pitching };
  }

  /* Colour for the man coming to bat, best first. earlier: the finished games before
     this one, in schedule order; log: what he has done today; teams: how many there are.
     A pitcher batting gets today's notes only. */
  var STREAK_FROM = 10, SLUMP_FROM = 12, LEADER_HR = 3, LEADER_RBI = 10;

  function hitterNotes(earlier, id, log, teams, pitcher) {
    var today = parseLog(log), notes = [];
    var missing = [['1', 'A single'], ['2', 'A double'], ['3', 'A triple'], ['4', 'A homer']]
      .filter(function (hit) { return log.indexOf(hit[0]) < 0; });
    if (!missing.length) notes.push('Has hit for the cycle today!');
    else if (missing.length === 1) notes.push(missing[0][1] + ' short of the cycle');
    var slam = log.indexOf('4rbbbb') >= 0;
    if (slam) notes.push('Grand slam today');
    if (today.HR >= 2) notes.push(today.HR + ' home runs today');
    if (today.RBI >= (slam ? 5 : 4)) notes.push(today.RBI + ' RBI today');
    if (today.H >= 3) notes.push(today.H + ' hits today');
    if (today.SB >= 2) notes.push(today.SB + ' stolen bases today');
    var strikeouts = today.SO >= 3 ? today.SO + ' strikeouts today' : null;

    if (!pitcher) {
      var all = {}, streak = 0, hitless = 0;
      var trail = function (text) {                       // at-bats since the last hit
        for (var i = 0; i < text.length; i++) {
          if ('1234'.indexOf(text[i]) >= 0) hitless = 0;
          else if ('okedtf'.indexOf(text[i]) >= 0) hitless++;
        }
      };
      earlier.forEach(function (game) {
        game.rows.forEach(function (row) {
          if (row.pos === 'SP' || row.pos === 'P') return;
          var s = parseLog(row.log);
          add(all[row.id] || (all[row.id] = {}), s);
          if (row.id !== id) return;
          streak = s.H ? streak + 1 : 0;
          trail(row.log || '');
        });
      });
      trail(log);
      var mine = add(add({ H: 0, AB: 0, HR: 0, RBI: 0 }, all[id] || {}), today);
      all[id] = mine;

      if (today.H && streak + 1 >= STREAK_FROM) notes.push('Hitting streak now ' + (streak + 1) + ' games');
      else if (!today.H && streak >= STREAK_FROM) notes.push(streak + '-game hitting streak on the line');

      var lead = function (value, others, what, text) {
        var best = Math.max.apply(null, [0].concat(others));
        if (value < best) return;
        notes.push((value > best ? 'Leads the league' : 'Tied for the league lead') + ' in ' + what + ' (' + text + ')');
      };
      var rest = Object.keys(all).filter(function (k) { return k !== id; }).map(function (k) { return all[k]; });
      var minAB = teams ? 2.6 * 2 * earlier.length / teams : 0;
      if (mine.HR >= LEADER_HR) lead(mine.HR, rest.map(function (b) { return b.HR; }), 'home runs', mine.HR);
      if (mine.RBI >= LEADER_RBI) lead(mine.RBI, rest.map(function (b) { return b.RBI; }), 'RBI', mine.RBI);
      if (minAB >= 20 && mine.AB >= minAB) {
        lead(round(mine.H / mine.AB, 3), rest.filter(function (b) { return b.AB >= minAB; })
          .map(function (b) { return round(b.H / b.AB, 3); }), 'batting', avg(mine.H, mine.AB));
      }
      if (strikeouts) notes.push(strikeouts);
      if (hitless >= SLUMP_FROM) notes.push('0 for the last ' + hitless);
    } else if (strikeouts) notes.push(strikeouts);
    return notes;
  }

  // rounds as the Python report does: an exact half goes to the even digit
  function round(x, places) {
    var half = x * Math.pow(2, places + 1);
    if (half % 2 === 1) {
      var k = Math.pow(10, places), low = Math.floor(x * k);
      return (low % 2 ? low + 1 : low) / k;
    }
    return Number(x.toFixed(places));
  }

  function avg(h, ab) {
    var text = round(ab ? h / ab : 0, 3).toFixed(3);
    return text.charAt(0) === '0' ? text.slice(1) : text;
  }

  function era(er, ip) { return ip ? round(9 * er / ip, 2).toFixed(2) : '-'; }

  var NONE = { R: 0, H: 0, HR: 0, BB: 0, SO: 0 };

  function opponent(game, team) { return team === game.away ? game.home : game.away; }

  /* What each lineup did in one game: {team: {R, H, HR, BB, SO}}. */
  function lineupTotals(game) {
    var out = {};
    game.rows.forEach(function (row) {
      if (row.pos === 'SP') return;
      var s = parseLog(row.log);
      var t = out[row.team] || (out[row.team] = { R: 0, H: 0, HR: 0, BB: 0, SO: 0 });
      Object.keys(t).forEach(function (k) { t[k] += s[k]; });
    });
    return out;
  }

  /* The most batters in a row struck out in this team's lineup. Nobody is substituted, so
     each man's first time up, taken down the order, then each man's second and so on, is
     the order they came to bat. */
  function strikeoutRun(rows, team) {
    var order = rows.filter(function (r) { return r.team === team && r.pos !== 'SP'; })
      .map(function (r) { return (r.log || '').replace(/[^o1234kedtfwah]/g, ''); });
    var most = 0, run = 0, up = true;
    for (var turn = 0; up; turn++) {
      up = false;
      order.forEach(function (log) {
        if (turn >= log.length) return;
        up = true;
        run = log[turn] === 'k' ? run + 1 : 0;
        most = Math.max(most, run);
      });
    }
    return most;
  }

  function top(list, compare, n) { return list.slice().sort(compare).slice(0, n || 5); }

  /* The leaders tables. finished is in schedule order; teams is how many there are.
     Each entry is {id, team, value}. */
  function leaders(finished, teams) {
    var bat = {}, pit = {}, batters = [], pitchers = [], streaks = [], streakOf = {}, run = {};
    finished.forEach(function (game) {
      var lineups = lineupTotals(game);
      game.rows.forEach(function (row) {
        if (row.pos === 'SP') {
          var p = pit[row.id];
          if (!p) {
            p = pit[row.id] = { id: row.id, team: row.team, W: 0, L: 0, IP: 0, ER: 0, K: 0, SHO: 0 };
            pitchers.push(p);
          }
          var against = lineups[opponent(game, row.team)] || NONE;
          if (row.dec === 'w') p.W++; else if (row.dec === 'l') p.L++;
          p.IP += row.ip || 0;
          p.ER += row.er || 0;
          p.K += against.SO;
          if (against.R === 0) p.SHO++;
          return;
        }
        var b = bat[row.id];
        if (!b) {
          b = bat[row.id] = { id: row.id, team: row.team };
          batters.push(b);
        }
        var s = parseLog(row.log);
        add(b, s);
        if (s.H) {
          run[row.id] = (run[row.id] || 0) + 1;
          var best = streakOf[row.id];
          if (!best) {
            best = streakOf[row.id] = { id: row.id, team: row.team, length: 0, active: false };
            streaks.push(best);
          }
          if (run[row.id] >= best.length) { best.length = run[row.id]; best.active = true; }
        } else {
          run[row.id] = 0;
          if (streakOf[row.id]) streakOf[row.id].active = false;
        }
      });
    });

    var teamGames = teams ? 2 * finished.length / teams : 0;
    var minAB = 2.6 * teamGames, minIP = teamGames;
    batters.forEach(function (b) {
      var onBase = b.AB + b.BB + b.HBP;
      b.BA = round(b.AB ? b.H / b.AB : 0, 3);
      b.OPS = (onBase ? (b.H + b.BB + b.HBP) / onBase : 0) + (b.AB ? (b.H + b['2B'] + 2 * b['3B'] + 3 * b.HR) / b.AB : 0);
      b.RP = b.R + b.RBI - b.HR;
      b.TB = b.H + b['2B'] + 2 * b['3B'] + 3 * b.HR;
    });
    pitchers.forEach(function (p) { p.ERA = round(p.IP ? p.ER * 9 / p.IP : 0, 2); });

    function most(list, key) {
      return top(list, function (a, b) { return b[key] - a[key]; })
        .map(function (x) { return { id: x.id, team: x.team, value: x[key] }; });
    }
    var hitters = batters.filter(function (b) { return b.AB >= minAB; });
    var arms = pitchers.filter(function (p) { return p.IP >= minIP; });
    var shutouts = pitchers.filter(function (p) { return p.SHO; });

    return {
      minAB: minAB, minIP: minIP,
      BA: most(hitters, 'BA'),
      OPS: most(hitters, 'OPS'),
      H: most(batters, 'H'),
      TB: most(batters, 'TB'),
      HR: most(batters, 'HR'),
      RBI: most(batters, 'RBI'),
      RP: most(batters, 'RP'),
      SB: most(batters, 'SB'),
      STREAK: top(streaks, function (a, b) { return b.length - a.length || b.active - a.active; })
        .map(function (x) { return { id: x.id, team: x.team, value: x.length, active: x.active }; }),
      ERA: top(arms, function (a, b) { return a.ERA - b.ERA; })
        .map(function (x) { return { id: x.id, team: x.team, value: x.ERA }; }),
      W: top(pitchers, function (a, b) { return b.W - a.W || a.L - b.L; })
        .map(function (x) { return { id: x.id, team: x.team, value: x.W, losses: x.L }; }),
      K: most(pitchers, 'K'),
      SHO: top(shutouts, function (a, b) { return b.SHO - a.SHO || a.ERA - b.ERA; })
        .map(function (x) { return { id: x.id, team: x.team, value: x.SHO }; })
    };
  }

  /* Single-game bests. Extra-inning games count only for grand slams and cycles.
     Each entry is {value, id (a player, or null for a team), team, opp, round, num}. */
  function gameHighs(finished) {
    var lists = {};
    ['R', 'H', 'HR', 'slams', 'RBI', 'RP', 'cycles', 'batterSO', 'teamR', 'teamH',
      'pitcherSO', 'pitcherRun', 'pitcherHR', 'pitcherBB', 'fewHits'].forEach(function (k) { lists[k] = []; });

    finished.forEach(function (game) {
      var extra = game.rows.some(function (r) { return r.pos === 'SP' && r.ip > 9; });
      var lineups = lineupTotals(game);
      var teamsSeen = [];
      function entry(list, value, id, team) {
        lists[list].push({ value: value, id: id, team: team, opp: opponent(game, team), round: game.round, num: game.num });
      }
      game.rows.forEach(function (row) {
        if (row.pos === 'SP') {
          if (extra) return;
          var against = lineups[opponent(game, row.team)] || NONE;
          entry('pitcherSO', against.SO, row.id, row.team);
          var inRow = strikeoutRun(game.rows, opponent(game, row.team));
          if (inRow > 1) entry('pitcherRun', inRow, row.id, row.team);
          entry('pitcherHR', against.HR, row.id, row.team);
          entry('pitcherBB', against.BB, row.id, row.team);
          if (against.H <= 1) entry('fewHits', against.H, row.id, row.team);
          return;
        }
        var s = parseLog(row.log), log = row.log || '';
        var slams = log.split('4rbbbb').length - 1;
        if (slams) entry('slams', slams, row.id, row.team);
        if (/1/.test(log) && /2/.test(log) && /3/.test(log) && /4/.test(log)) entry('cycles', s.H, row.id, row.team);
        if (extra) return;
        if (teamsSeen.indexOf(row.team) < 0) teamsSeen.push(row.team);
        entry('R', s.R, row.id, row.team);
        entry('H', s.H, row.id, row.team);
        entry('HR', s.HR, row.id, row.team);
        entry('RBI', s.RBI, row.id, row.team);
        entry('RP', s.R + s.RBI - s.HR, row.id, row.team);
        entry('batterSO', s.SO, row.id, row.team);
      });
      teamsSeen.forEach(function (team) {
        entry('teamR', lineups[team].R, null, team);
        entry('teamH', lineups[team].H, null, team);
      });
    });

    var out = {};
    Object.keys(lists).forEach(function (k) {
      var compare;
      // ties: the latest game first
      if (k === 'slams' || k === 'cycles') compare = function (a, b) { return b.num - a.num; };
      else if (k === 'fewHits') compare = function (a, b) { return a.value - b.value || b.num - a.num; };
      else compare = function (a, b) { return b.value - a.value || b.num - a.num; };
      out[k] = top(lists[k], compare);
    });
    return out;
  }

  var HIT_HEADERS = ['G', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO', 'SB', 'BA', 'OBP', 'SLG', 'OPS', 'OPS+', 'RP'];
  var PITCH_HEADERS = ['G', 'W', 'L', 'ShO', 'IP', 'ER', 'ERA', 'ERA+', 'K', 'H', 'BB', 'HR', 'WHIP', 'K/9', 'RS/G'];
  var HIT_COUNTS = ['AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'HBP', 'SO', 'SB'];
  var PITCH_COUNTS = ['G', 'W', 'L', 'SHO', 'IP', 'ER', 'K', 'RS', 'H', 'BB', 'HR'];

  function obpSlg(s) {
    var onBase = s.AB + s.BB + s.HBP;
    return {
      obp: onBase ? (s.H + s.BB + s.HBP) / onBase : null,
      slg: s.AB ? (s.H + s['2B'] + 2 * s['3B'] + 3 * s.HR) / s.AB : null
    };
  }

  function ratio(a, b) { return b ? a / b : null; }
  function two(x) { return x === null ? '-' : round(x, 2).toFixed(2); }

  function hitCells(s, league) {
    var r = obpSlg(s);
    var plus = league.obp && league.slg
      ? Math.floor(((r.obp || 0) / league.obp + (r.slg || 0) / league.slg) / 2 * 100 + 0.5) : '-';
    return [s.G, s.AB, s.R, s.H, s['2B'], s['3B'], s.HR, s.RBI, s.BB, s.SO, s.SB,
      avg(s.H, s.AB), avg(r.obp || 0, 1), avg(r.slg || 0, 1), avg((r.obp || 0) + (r.slg || 0), 1), plus,
      s.R + s.RBI - s.HR];
  }

  function pitchCells(s, league) {
    var earned = ratio(s.ER * 9, s.IP);
    var plus = earned && league.era ? Math.floor(league.era / earned * 100 + 0.5) : '-';
    return [s.G, s.W, s.L, s.SHO, round(s.IP, 1).toFixed(1), s.ER.toFixed(0), two(earned), plus, s.K, s.H, s.BB, s.HR,
      two(ratio(s.H + s.BB, s.IP)), two(ratio(s.K * 9, s.IP)), two(ratio(s.RS, s.G))];
  }

  function sum(list, keys) {
    var total = {};
    keys.forEach(function (k) { total[k] = list.reduce(function (n, x) { return n + x[k]; }, 0); });
    return total;
  }

  function compareKeys(a, b) {
    for (var i = 0; i < a.length; i++) {
      if (a[i] < b[i]) return -1;
      if (a[i] > b[i]) return 1;
    }
    return 0;
  }

  /* Every team's players and totals, teams in standings order. names: {id: name}. */
  function teamStats(finished, teams, names) {
    var hit = {}, pit = {}, hitters = [], pitchers = [], games = {};
    finished.forEach(function (game) {
      var lineups = lineupTotals(game);
      [game.away, game.home].forEach(function (t) { games[t] = (games[t] || 0) + 1; });
      game.rows.forEach(function (row) {
        if (row.pos === 'SP') {
          var p = pit[row.id];
          if (!p) {
            p = pit[row.id] = { id: row.id, team: row.team };
            PITCH_COUNTS.forEach(function (k) { p[k] = 0; });
            pitchers.push(p);
          }
          var against = lineups[opponent(game, row.team)] || NONE;
          p.G++;
          p.RS += (lineups[row.team] || NONE).R;
          p.IP += row.ip || 0;
          p.ER += row.er || 0;
          if (row.dec === 'w') p.W++; else if (row.dec === 'l') p.L++;
          p.K += against.SO;
          if (against.R === 0) p.SHO++;
          ['H', 'BB', 'HR'].forEach(function (k) { p[k] += against[k]; });
          return;
        }
        var b = hit[row.id];
        if (!b) {
          b = hit[row.id] = { id: row.id, team: row.team, G: 0 };
          HIT_COUNTS.forEach(function (k) { b[k] = 0; });
          hitters.push(b);
        }
        var s = parseLog(row.log);
        b.G++;
        HIT_COUNTS.forEach(function (k) { b[k] += s[k]; });
      });
    });

    var all = obpSlg(sum(hitters, HIT_COUNTS));
    var allArms = sum(pitchers, ['ER', 'IP']);
    var league = { obp: all.obp, slg: all.slg, era: ratio(allArms.ER * 9, allArms.IP) };
    var teamGames = teams.length ? 2 * finished.length / teams.length : 0;
    var minAB = 2.6 * teamGames, minIP = teamGames;

    return {
      hitHeaders: HIT_HEADERS, pitchHeaders: PITCH_HEADERS,
      teams: standings(teams, finished).map(function (record) {
        var team = record.team;
        var mine = function (x) { return x.team === team; };
        var bats = hitters.filter(mine), arms = pitchers.filter(mine);
        // added up before sorting, in the report's order, so fractions of innings round alike
        var armTotal = sum(arms, PITCH_COUNTS);
        // players who qualify for the leaders come first, then by average or ERA
        bats.sort(function (a, b) {
          var key = function (x) { return [x.AB < minAB ? 1 : 0, x.AB ? -x.H / x.AB : 1, -x.AB, names[x.id]]; };
          return compareKeys(key(a), key(b));
        });
        arms.sort(function (a, b) {
          var key = function (x) { return [x.IP < minIP ? 1 : 0, x.IP ? x.ER * 9 / x.IP : Infinity, -x.IP, names[x.id]]; };
          return compareKeys(key(a), key(b));
        });
        var batTotal = sum(bats, HIT_COUNTS);
        batTotal.G = games[team] || 0;
        return {
          team: team, W: record.W, L: record.L,
          hitting: bats.map(function (x) { return { id: x.id, cells: hitCells(x, league) }; }),
          hitTotal: hitCells(batTotal, league),
          pitching: arms.map(function (x) { return { id: x.id, cells: pitchCells(x, league) }; }),
          pitchTotal: pitchCells(armTotal, league)
        };
      })
    };
  }

  /* Everything added up over the whole tournament. "Per game" is for one team in one game.
     Returns {games, batting: {rates, counts}, pitching: {rates, counts}, results}; each
     rate is [label, text] and each count is [label, total, per game]. */
  function league(finished) {
    var bat = {}, sac = 0, sf = 0, dp = 0, ip = 0, er = 0;
    var shutouts = 0, oneRun = 0, extra = 0, homeWins = 0;
    HIT_COUNTS.concat('PA', 'E').forEach(function (k) { bat[k] = 0; });
    finished.forEach(function (game) {
      var long = false;
      game.rows.forEach(function (row) {
        if (row.pos === 'SP') {
          ip += row.ip || 0;
          er += row.er || 0;
          if (row.ip > 9) long = true;
          return;
        }
        var s = parseLog(row.log), log = row.log || '';
        Object.keys(bat).forEach(function (k) { bat[k] += s[k]; });
        sac += count(log, 'a');
        sf += log.split('ab').length - 1;          // a sacrifice that drove in a run
        dp += count(log, 'dt');
      });
      var t = summary(game.rows, game.away, game.home);
      var away = t[game.away].R, home = t[game.home].R;
      shutouts += (away === 0 ? 1 : 0) + (home === 0 ? 1 : 0);
      if (Math.abs(away - home) === 1) oneRun++;
      if (home > away) homeWins++;
      if (long) extra++;
    });

    var games = finished.length, sides = 2 * games;
    var per = function (n) { return two(ratio(n, sides)); };
    var line = function (label, n) { return [label, n, per(n)]; };
    var rate = obpSlg(bat), ba = ratio(bat.H, bat.AB) || 0, obp = rate.obp || 0, slg = rate.slg || 0;
    var share = function (n) { return bat.PA ? round(100 * n / bat.PA, 1).toFixed(1) + '%' : '-'; };
    var nine = function (n) { return two(ratio(9 * n, ip)); };

    return {
      games: games,
      batting: {
        rates: [['BA', avg(bat.H, bat.AB)], ['OBP', avg(obp, 1)], ['SLG', avg(slg, 1)], ['OPS', avg(obp + slg, 1)],
          ['ISO', avg(slg - ba, 1)], ['BABIP', avg(bat.H - bat.HR, bat.AB - bat.SO - bat.HR + sf)],
          ['HR %', share(bat.HR)], ['BB %', share(bat.BB)], ['SO %', share(bat.SO)]],
        counts: [line('Runs', bat.R), line('Plate appearances', bat.PA), line('At bats', bat.AB), line('Hits', bat.H),
          line('Singles', bat.H - bat['2B'] - bat['3B'] - bat.HR), line('Doubles', bat['2B']), line('Triples', bat['3B']),
          line('Home runs', bat.HR), line('Runs batted in', bat.RBI), line('Walks', bat.BB), line('Hit by pitch', bat.HBP),
          line('Strikeouts', bat.SO), line('Stolen bases', bat.SB), line('Sacrifices', sac), line('Double plays', dp)]
      },
      pitching: {
        rates: [['ERA', era(er, ip)], ['RA/9', nine(bat.R)], ['ER/R', bat.R ? avg(er, bat.R) : '-'], ['WHIP', two(ratio(bat.H + bat.BB, ip))],
          ['H/9', nine(bat.H)], ['HR/9', nine(bat.HR)], ['BB/9', nine(bat.BB)], ['K/9', nine(bat.SO)],
          ['K/BB', two(ratio(bat.SO, bat.BB))]],
        counts: [['Innings pitched', innings(ip), per(ip)], line('Earned runs', er), line('Unearned runs', bat.R - er),
          line('Errors', bat.E), line('Shutouts', shutouts)]
      },
      results: games ? [['Home team record', homeWins + '-' + (games - homeWins)],
        ['Runs per game, both teams', two(ratio(bat.R, games))],
        ['One-run games', oneRun], ['Extra-inning games', extra]] : []
    };
  }

  function innings(ip) {
    var outs = Math.round(ip * 3);
    return Math.floor(outs / 3) + '.' + (outs % 3);
  }

  var api = { parseLog: parseLog, summary: summary, standings: standings, totals: totals,
              leaders: leaders, hitterNotes: hitterNotes, gameHighs: gameHighs, teamStats: teamStats, pitchingGroups: pitchingGroups, league: league, avg: avg, era: era, innings: innings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Stats = api;
})(this);
