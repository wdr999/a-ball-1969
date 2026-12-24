/* One game, one roll at a time. The rules are apba-web's official chart engine:
   the chart results are worked out by official_chart.py when data.js is built, and
   this file books them the way League.apba_official and play_baseball_game in
   apba-web\backend\app\game.py do. No pitching changes or substitutions.

   game = Game.create(data, gameNumber)
   game.act(type, die)   type is 'swing' or 'bunt'; die() gives 1-6. Two dice: the
                         red one is the tens, the white one the ones.

   The cards are double-column: a 0 means roll again and read column 2 at that face,
   which is a second act(). While game.column2 is set that is what the next one does.
   A column-2 7 or 8 is read as against a Grade D pitcher, and data.reassign holds the
   chart's "Double Column Cards, use #N result" notes (apba-web's second_column.py).

   The count is kept too. A result that is only a pitch (Ball, Strike, Foul, two balls
   against a Z, a runner play that names one, "one strike on batter" after a steal) goes
   on it, and ball four or strike three ends the at-bat. A foul is never strike three,
   except a foul bunt. apba-web keeps no count: act(type, die, true) plays its way.

   A saved game is just the list of actions with their dice, so replaying the list
   rebuilds it exactly. Actions rolled with the count carry c: 1; older ones don't. */
(function (root) {
  'use strict';

  var BASE_WORDS = ['1st', '2nd', '3rd'];
  var ORDINAL = ['', '1st', '2nd', '3rd'];
  function ordinal(n) { return ORDINAL[n] || n + 'th'; }

  var HIT_KINDS = ['HR', '3B', '2B', '1B', 'ERR', 'ERR2'];
  var SAFE_HITS = ['HR', '3B', '2B', '1B'];
  var SPOTS = {
    P: 'pitcher', C: 'catcher', '1B': 'first baseman', '2B': 'second baseman', '3B': 'third baseman',
    SS: 'shortstop', LF: 'left fielder', CF: 'center fielder', RF: 'right fielder'
  };
  var VERBS = {
    HR: 'homers', '3B': 'triples', '2B': 'doubles', '1B': 'singles', BB: 'walks', HBP: 'is hit by a pitch',
    SO: 'strikes out', FC: 'reaches on a fielder’s choice', CI: 'reaches on catcher’s interference',
    DP: 'hits into a double play', TP: 'hits into a triple play', ERR: 'reaches on an error',
    ERR2: 'reaches second on an error'
  };
  var LABELS = {
    HR: 'HOME RUN', '3B': 'TRIPLE', '2B': 'DOUBLE', '1B': 'SINGLE', BB: 'WALK', HBP: 'HIT BY PITCH',
    SO: 'STRIKEOUT', FC: 'FIELDER’S CHOICE', CI: 'INTERFERENCE', DP: 'DOUBLE PLAY', TP: 'TRIPLE PLAY',
    ERR: 'ERROR', ERR2: 'TWO-BASE ERROR'
  };
  var OUT_WORDS = { fly: ['flies out', 'FLY OUT'], ground: ['grounds out', 'GROUND OUT'],
                    pop: ['pops out', 'POP OUT'], line: ['lines out', 'LINE OUT'] };

  function speedOf(runner) { return runner.batter.card.speed || '-'; }

  /* The chart result of `number` for this situation. The charts give some results twice, for the
     infield in and back; infieldIn picks the first, and otherwise the infield is back. */
  function chartResult(data, sit, number, grade, outs, speeds, letters, infieldIn) {
    var key = sit + '|' + number + '|' + (number <= 11 ? (grade === 'A&C' ? 'A' : grade) : '-');
    var cell = data.chart.cells[key];
    var drawnIn = !!(infieldIn && cell.in);
    if (drawnIn) cell = cell.in;
    var index = cell.o;
    if (cell.by) {
      var parts = [outs === 2 ? '1' : '0', speeds, letters];
      index = cell.o[cell.by.map(function (i) { return parts[i]; }).join('|')];
    }
    return { result: data.chart.outcomes[index], text: cell.t, infield: drawnIn };
  }

  // the bunt chart: a W or Z pitcher, or a Fast or Slow runner, can change a result
  function buntResult(data, sit, number, bases, batter, letters) {
    var entry = data.bunts[sit + '|' + number];
    var who = ['W', 'Z'].filter(function (l) { return entry[l] && letters.indexOf(l) >= 0; })[0] ||
      ['F1', 'S1', 'Fb', 'Sb'].filter(function (k) {
        if (!entry[k]) return false;
        var man = k[1] === 'b' ? batter : bases[0] && bases[0].batter;
        return man && man.card.speed === k[0];
      })[0];
    return { result: entry[who || 'base'], text: entry.t };
  }

  /* A chart outcome as a plain object, so it can be adjusted. */
  function unpack(r) {
    var runners = {};
    Object.keys(r[2]).forEach(function (k) { runners[k] = r[2][k]; });
    return { kind: r[0], batter: r[1], runners: runners, sub: r[3], err: r[4], cond: r[5], batterSb: r[6] };
  }

  /* The pitches a result that isn't a finished at-bat puts on the batter, from the
     chart's wording; null when it names none (a steal, a wild pitch, rain). */
  function pitchOf(text, kind) {
    var said = text.replace(/^[CD]-/, '');
    function pitch(balls, strikes, foul) { return { balls: balls, strikes: strikes, foul: !!foul }; }
    if (kind === 'NOPA' && /\bZZ?\b[^)]*\b2 balls/.test(said)) return pitch(2, 0);
    if (/^ball\b/i.test(said)) return pitch(1, 0);
    if (/^two strikes/i.test(said)) return pitch(0, 2);
    if (/^(foul )?strike\b/i.test(said)) return pitch(0, 1);      // "Foul strike" is the bunt chart's
    if (/^foul\b/i.test(said)) return pitch(0, 1, true);
    return null;
  }

  /* "two balls, one strike on batter": pitches the next man saw while the hitter stole. */
  function nextCount(text) {
    var words = { one: 1, two: 2, three: 3 };
    function find(what) {
      var found = new RegExp('\\b(one|two|three|\\d) ' + what + 's?\\b', 'i').exec(text);
      return found ? words[found[1].toLowerCase()] || Number(found[1]) : 0;
    }
    return { balls: find('ball'), strikes: find('strike') };
  }

  /* The third-out rules (official_chart.resolve). */
  function settle(o, outsBefore) {
    var from = Object.keys(o.runners).map(Number).sort(function (a, b) { return b - a; });
    var outs = from.filter(function (r) { return o.runners[r] === 'X'; }).length + (o.batter === 'X' ? 1 : 0);
    var over = outsBefore + outs >= 3;
    if (outsBefore + outs > 3) outs = 3 - outsBefore;
    var scorers = from.filter(function (r) { return o.runners[r] === 'S'; });
    if (over) {
      scorers = HIT_KINDS.indexOf(o.kind) < 0 ? []
        : scorers.filter(function (r) { return o.cond.indexOf(r) < 0; });
    }
    return { outs: outs, scorers: scorers, batterScores: o.batter === 'S',
             runs: scorers.length + (o.batter === 'S' ? 1 : 0) };
  }

  /* Earned runs of a half inning (reconstruct_inning): a man on by error is an out,
     and runs that scored on an error are not earned. */
  function reconstruct(events) {
    var outs = 0, earned = 0;
    for (var i = 0; i < events.length && outs < 3; i++) {
      var e = events[i];
      if (e.roe) { outs += 1; continue; }
      outs += e.outs;
      earned += e.runs - e.errRuns;
    }
    return earned;
  }

  function blankBatting() {
    return { PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, HR: 0, BB: 0, HBP: 0, SO: 0,
             SB: 0, CS: 0, RBI: 0, R: 0 };
  }

  function create(data, number) {
    var meta = data.games.filter(function (x) { return x.num === number; })[0];

    function side(team) {
      var t = meta.teams[team];
      return {
        team: team, name: data.names[team],
        lineup: t.lineup.map(function (entry) {
          return { id: entry[0], pos: entry[1], card: data.batting[entry[0]], log: '', s: blankBatting() };
        }),
        pitcher: {
          id: t.starter, card: data.pitching[t.starter],
          s: { outs: 0, H: 0, R: 0, ER: 0, BB: 0, SO: 0, HR: 0, HBP: 0, BF: 0 },
          decision: ''
        },
        next: 0, runs: 0, hits: 0, errors: 0, line: []
      };
    }

    var G = {
      meta: meta,
      sides: [side(meta.away), side(meta.home)],
      inning: 1, half: 0, outs: 0, bases: [null, null, null], balls: 0, strikes: 0,
      pending: 'pa', over: false, plays: [], last: null,
      column2: null               // the roll that showed 0, while column 2 is still to be rolled
    };
    var events = [];            // this half inning, one entry per plate appearance
    var pa = null;              // the plate appearance under way

    function bat() { return G.sides[G.half]; }
    function fld() { return G.sides[1 - G.half]; }
    G.bat = bat;
    G.fld = fld;
    G.batter = function () { return bat().lineup[bat().next]; };

    G.say = function (text, kind) {
      G.plays.push({ kind: kind || 'play', text: text, inning: G.inning, half: G.half });
    };

    function newPA() { pa = { outs: 0, runs: 0, errRuns: 0, roe: false, started: false }; }

    function closePA() {
      if (pa.started) events.push(pa);
      newPA();
    }

    // the earned runs of this half inning so far
    G.earned = function () { return reconstruct(pa && pa.started ? events.concat([pa]) : events); };

    function walkedOff() {
      return G.half === 1 && G.inning >= 9 && bat().runs > fld().runs;
    }

    function startHalf() {
      var b = bat();
      b.line.push(0);
      G.outs = 0;
      G.balls = 0;
      G.strikes = 0;
      G.bases = [null, null, null];
      events = [];
      newPA();
      G.say((G.half ? 'Bottom' : 'Top') + ' of the ' + ordinal(G.inning) + ': ' + b.name, 'half');
    }

    function finish() {
      var v = G.sides[0], h = G.sides[1];
      var winner = v.runs > h.runs ? v : h;
      var loser = winner === v ? h : v;
      winner.pitcher.decision = 'W';
      loser.pitcher.decision = 'L';
      G.over = true;
      G.pending = null;
      G.say('Final: ' + v.name + ' ' + v.runs + ', ' + h.name + ' ' + h.runs, 'final');
    }

    /* After any roll: move on to the next half inning, or end the game. */
    function advance() {
      if (G.outs < 3 && !walkedOff()) return;
      closePA();
      fld().pitcher.s.ER += reconstruct(events);
      events = [];
      var v = G.sides[0], h = G.sides[1];
      if (walkedOff()) return finish();
      if (G.half === 0) {
        if (G.inning >= 9 && h.runs > v.runs) return finish();
        G.half = 1;
      } else {
        if (G.inning >= 9 && h.runs !== v.runs) return finish();
        G.half = 0;
        G.inning += 1;
      }
      startHalf();
    }

    function baseText() {
      var on = [];
      G.bases.forEach(function (r, i) {
        if (r) on.push(BASE_WORDS[i] + ': ' + r.batter.card.last);
      });
      return on.length ? '  [' + on.join(', ') + ']' : '';
    }

    // " (Name)" of the man playing that position in the field
    function fielder(pos) {
      if (pos === 'P') return ' (' + fld().pitcher.card.name + ')';
      var man = fld().lineup.filter(function (b) { return b.pos === pos; })[0];
      return man ? ' (' + man.card.name + ')' : '';
    }

    /* Where the ball went, from the chart's wording and fielding credits. */
    function where(o, text) {
      var found;
      if (o.kind === 'ERR' || o.kind === 'ERR2') {
        found = /E-(P|C|1B|2B|3B|SS|LF|CF|RF)\b/.exec(text);
        return found ? ' by the ' + SPOTS[found[1]] + fielder(found[1]) : '';
      }
      if (SAFE_HITS.indexOf(o.kind) >= 0) {
        found = /\b(?:to|over) (left|right)?[ -]?(center|left|right)\b/i.exec(text);
        if (!found) return '';
        var side = ((found[1] ? found[1] + '-' : '') + found[2]).toLowerCase();
        var pos = found[1] ? 'CF' : { left: 'LF', center: 'CF', right: 'RF' }[found[2].toLowerCase()];
        return o.kind === 'HR' ? ' to ' + side + ' field' : ' to ' + side + fielder(pos);
      }
      if (o.kind === 'OUT') {
        found = (o.sub === 'ground' ? /A-(P|C|1B|2B|3B|SS)\b/ : /PO-(P|C|1B|2B|3B|SS|LF|CF|RF)\b/).exec(text);
        return found ? ' to the ' + SPOTS[found[1]] + fielder(found[1]) : '';
      }
      return '';
    }

    /* Ball four or strike three, with whatever the runners did on the pitch. */
    function endCount(o, kind) {
      var moving = !(kind === 'SO' && G.outs === 2);    // strike three ends the inning first
      var runners = {}, forced = kind === 'BB';
      [1, 2, 3].forEach(function (base) {
        if (!G.bases[base - 1]) { forced = false; return; }
        var to = moving && o.runners[base] !== undefined ? o.runners[base] : base;
        var next = base === 3 ? 'S' : base + 1;
        if (forced && to !== 'X' && to !== 'S' && (next === 'S' || to < next)) to = next;
        runners[base] = to;
      });
      return { kind: kind, batter: kind === 'BB' ? 1 : 'X', runners: runners, sub: moving ? o.sub : null,
               err: moving ? o.err : 0, cond: [], batterSb: 0 };
    }

    function swingOrBunt(type, die, counting, infieldIn) {
      var batter = G.batter(), pitcher = fld().pitcher;
      var dice = [die(), die()];
      var first = G.column2;          // set when this roll reads column 2
      var face = (first ? batter.card.col2 : batter.card.faces)[(dice[0] - 1) * 6 + dice[1] - 1];
      var roll = '' + dice[0] + dice[1];
      G.column2 = null;
      if (!first && face === '0' && batter.card.col2) {
        G.column2 = { type: type, roll: roll, batter: batter.id };
        G.last = { batter: batter.id, dice: dice, roll: roll, face: face, chart: '', bunt: type === 'bunt',
                   label: 'ROLL AGAIN', note: 'A 0: roll again and read column 2.', text: '' };
        return;
      }
      var sit = Number(G.bases.map(function (r, i) { return r ? i + 1 : ''; }).join('') || 0);
      var num = parseInt(face, 10);
      var grade = pitcher.card.grade, notes = [];
      if (first && (face === '7' || face === '8')) {
        grade = 'D';
        if (type === 'swing' && pitcher.card.grade !== 'D') notes.push('Column-2 ' + face + ': read as against a Grade D pitcher.');
      }
      if (first && type === 'swing' && data.reassign[sit + '|' + face]) {
        num = Number(data.reassign[sit + '|' + face]);
        notes.push('Column-2 ' + face + ' here: use the ' + num + '.');
      }
      var runners = G.bases.filter(Boolean);
      var found = type === 'bunt'
        ? buntResult(data, sit, num, G.bases, batter, pitcher.card.ratings)
        : chartResult(data, sit, num, grade, G.outs, runners.map(speedOf).join(''), pitcher.card.ratings,
          infieldIn && G.canInfield());
      var o = unpack(found.result);
      var shown = { batter: batter.id, dice: dice, roll: roll, face: face, number: num, chart: found.text, bunt: type === 'bunt' };
      if (first) shown.first = first.roll;
      if (found.infield) shown.infield = true;
      if (notes.length) shown.note = notes.join(' ');
      G.last = shown;
      pa.started = true;

      // "14*": after a walk the batter steals 2nd, when nobody is forced and 2nd is open
      var steal14 = false;
      if (type === 'swing' && face === '14*' && o.kind === 'BB' && o.batter === 1 && (sit === 0 || sit === 3)) {
        o.batter = 2;
        steal14 = true;
      }

      var running = o.kind === 'RUN';   // only the runners' doing: told and booked that way
      var pitch = counting && (running || o.kind === 'NOPA') ? pitchOf(found.text, o.kind) : null;
      var full = null;                  // 'BB' or 'SO' when this pitch ends the at-bat
      if (pitch) {
        G.balls += pitch.balls;
        if (!pitch.foul || G.strikes < 2) G.strikes += pitch.strikes;
        full = G.strikes >= 3 ? 'SO' : G.balls >= 4 ? 'BB' : null;
        if (full) {
          o = endCount(o, full);
          notes.push(full === 'BB' ? 'Ball four.' : type === 'bunt' ? 'Strike three, bunting.' : 'Strike three.');
          shown.note = notes.join(' ');
        }
      }
      function count() { return pitch ? 'Count ' + G.balls + '-' + G.strikes + '. ' : ''; }

      if (o.kind === 'NOPA') {
        var word = /^(foul strike|foul|ball|strike|two strikes)/i.exec(found.text.replace(/^[CD]-/, ''));
        shown.label = /rain|game called/i.test(found.text) ? 'NO PLAY' : word ? word[1].toUpperCase() : 'NO PLAY';
        if (pitch && pitch.balls === 2) shown.label = 'TWO BALLS';
        notes.push(count() + 'Same batter: ' + (type === 'bunt' ? 'roll again.' : 'swing again.'));
        shown.note = notes.join(' ');
        shown.text = '';
        return;
      }

      var res = settle(o, G.outs);
      // the bunt chart's rule: a bunt that scores the winning run is a single, with no play at first
      if (type === 'bunt' && (o.kind === 'OUT' || o.kind === 'FC') && G.half === 1 && G.inning >= 9 &&
          bat().runs + res.runs > fld().runs) {
        Object.keys(o.runners).forEach(function (r) { if (o.runners[r] === 'X') o.runners[r] = Number(r); });
        o.kind = '1B';
        o.batter = 1;
        res = settle(o, G.outs);
        notes.push('Winning run: the bunt counts as a single.');
        shown.note = notes.join(' ');
      }

      // The game ends at the winning run, except on a home run (as in the Dice 2025 app; apba-web counts
      // every run on the play). Official scoring then gives the batter only as many bases as the man with
      // the winning run advanced.
      var dropped = 0;
      if (o.kind !== 'HR' && G.half === 1 && G.inning >= 9 && bat().runs + res.runs > fld().runs) {
        var needed = fld().runs - bat().runs + 1;
        var asCharted = o.kind;
        dropped = res.runs - needed;
        if (res.scorers.length >= needed) {               // lead runner first, so the batter is the last in line
          res.scorers = res.scorers.slice(0, needed);
          res.batterScores = false;
        }
        res.runs = needed;
        var bases123 = ['1B', '2B', '3B'];
        if (bases123.indexOf(o.kind) >= 0) {
          var went = res.batterScores ? 4 : 4 - res.scorers[needed - 1];
          o.kind = bases123[Math.min(bases123.indexOf(o.kind) + 1, went) - 1];
          if (o.kind !== asCharted) {
            notes.push('Walk-off: the ' + LABELS[asCharted].toLowerCase() + ' counts as a ' + LABELS[o.kind].toLowerCase() + '.');
            shown.note = notes.join(' ');
          }
        }
        if (dropped || o.kind !== asCharted) G.walkOff = { dropped: dropped };
      }

      var runsBefore = bat().runs;
      var errRuns = Math.max(0, Math.min(o.err, res.runs + dropped) - dropped);
      var isPA = o.kind !== 'RUN';
      var moved = [];                 // sentences about the runners
      var sacrifice = false;

      function runnerAt(r) { return G.bases[r - 1]; }

      function scores(man) {
        man.s.R += 1;
        man.log += 'r';
        bat().runs += 1;
        bat().line[bat().line.length - 1] += 1;
        pitcher.s.R += 1;
      }

      function book(code, rbi) {
        batter.log += code + new Array(rbi + 1).join('b');
        batter.s.RBI += rbi;
      }

      var b = batter.s, q = pitcher.s;
      if (isPA) {
        b.PA += 1;
        q.BF += 1;
      }
      if (SAFE_HITS.indexOf(o.kind) >= 0) {
        b.AB += 1; b.H += 1; q.H += 1; bat().hits += 1;
        if (o.kind !== '1B') b[o.kind] += 1;
        if (o.kind === 'HR') q.HR += 1;
        book({ '1B': '1', '2B': '2', '3B': '3', HR: '4' }[o.kind], res.runs - errRuns);
      } else if (o.kind === 'ERR' || o.kind === 'ERR2') {
        b.AB += 1; fld().errors += 1; pa.roe = true;
        book('e', 0);
        errRuns = 0;                  // the whole play is taken out of the earned runs
      } else if (o.kind === 'FC') {
        b.AB += 1;
        book('f', res.runs - errRuns);
      } else if (o.kind === 'BB') {
        b.BB += 1; q.BB += 1;
        book('w', res.runs);
        errRuns = 0;
        if (steal14) { b.SB += 1; batter.log += 's'; }
      } else if (o.kind === 'HBP' || o.kind === 'CI') {
        b.HBP += 1; q.HBP += 1;
        book('h', res.runs);
        errRuns = 0;
      } else if (o.kind === 'SO') {
        b.AB += 1; b.SO += 1; q.SO += 1;
        book('k', 0);
        errRuns = 0;
      } else if (isPA) {              // OUT, DP, TP
        var advanced = Object.keys(o.runners).some(function (r) {
          var v = o.runners[r];
          return v === 'S' ? res.runs > 0 : v !== 'X' && v > Number(r);
        });
        sacrifice = type === 'bunt' && res.outs === 1 && o.batter === 'X' && advanced;
        if (res.outs >= 3) { b.AB += 1; book('o', 0); }
        else if (res.outs === 2) { b.AB += 1; book('d', 0); }
        else if (sacrifice || (type === 'swing' && o.sub === 'fly' && res.runs > 0)) book('a', res.runs);
        else { b.AB += 1; book('o', res.runs); }
        errRuns = 0;
      }

      // the runners who scored, then the ones put out or (with no batter's result) moved
      var scored = [];
      if (res.batterScores) { scored.push(batter); scores(batter); }
      if (o.kind === 'HR') batter.log = batter.log.replace(/4(b*)r$/, '4r$1');
      var steals = o.sub === 'steal' || o.sub === 'sb';
      res.scorers.forEach(function (r) {
        var man = runnerAt(r).batter;
        scored.push(man);
        scores(man);
        if (running && steals) { man.s.SB += 1; man.log += 's'; moved.push(man.card.name + ' steals home.'); }
      });
      Object.keys(o.runners).map(Number).sort(function (x, y) { return y - x; }).forEach(function (r) {
        var man = runnerAt(r).batter, to = o.runners[r];
        if (to === 'X') {
          if (running) {
            if (o.sub === 'po') moved.push(man.card.name + ' is picked off.');
            else { man.s.CS += 1; moved.push(man.card.name + ' is out ' + (o.sub === 'cs' ? 'on the bases.' : 'stealing.')); }
          } else if (o.kind !== 'DP' || o.batter !== 'X' || type === 'bunt') {
            moved.push(man.card.name + ' is thrown out.');
          }
        } else if (running && typeof to === 'number' && to > r) {
          if (steals) { man.s.SB += 1; man.log += 's'; moved.push(man.card.name + ' steals ' + BASE_WORDS[to - 1] + '.'); }
          else moved.push(man.card.name + ' goes to ' + BASE_WORDS[to - 1] + '.');
        }
      });
      if (o.batter === 'X' && SAFE_HITS.concat('ERR', 'ERR2').indexOf(o.kind) >= 0) {
        moved.push(batter.card.name + ' is thrown out trying for another base.');
      }
      if (o.batterSb && isPA && o.batter === 2 && !steal14) {
        b.SB += 1;
        batter.log += 's';
        moved.push(batter.card.name + ' then steals second.');
      }

      var bases = [null, null, null];
      Object.keys(o.runners).forEach(function (r) {
        if (typeof o.runners[r] === 'number') bases[o.runners[r] - 1] = runnerAt(Number(r));
      });
      if (isPA && typeof o.batter === 'number') bases[o.batter - 1] = { batter: batter };
      G.bases = bases;

      G.outs += res.outs;
      q.outs += res.outs;
      pa.outs += res.outs;
      pa.runs += bat().runs - runsBefore;
      pa.errRuns += errRuns;

      /* ---- say what happened ---- */
      var name = batter.card.name, text, label, verb;
      if (!isPA) {
        var called = { wp: 'Wild pitch', pb: 'Passed ball', balk: 'Balk' }[o.sub];
        label = called ? called.toUpperCase()
          : steals ? (res.outs ? 'STEAL ATTEMPT' : 'STOLEN BASE')
          : o.sub === 'po' ? 'PICKED OFF' : res.outs ? 'OUT ON THE BASES' : 'RUNNERS MOVE';
        text = (called ? called + '. ' : '') + moved.join(' ');
        notes.push(count() + 'Same batter: ' + (type === 'bunt' ? 'roll again.' : 'swing again.'));
        shown.note = notes.join(' ');
      } else {
        if (o.kind === 'OUT' && type === 'swing') {
          verb = (OUT_WORDS[o.sub] || OUT_WORDS.ground);
          label = verb[1];
          text = name + ' ' + verb[0] + where(o, found.text) + '.';
          if (o.sub === 'fly' && res.runs > 0) label = 'SACRIFICE FLY';
        } else if (o.kind === 'OUT') {
          label = sacrifice ? 'SACRIFICE' : 'BUNT OUT';
          text = name + (sacrifice ? ' sacrifices.' : ' bunts and is out.');
        } else {
          label = LABELS[o.kind];
          text = name + ' ' + VERBS[o.kind] + where(o, found.text) +
            (full ? (full === 'BB' ? ' (ball four)' : ' (strike three)') : '') + '.';
          if (type === 'bunt' && o.kind === '1B') { label = 'BUNT SINGLE'; text = name + ' beats out a bunt.'; }
        }
        if (o.kind === 'DP' && res.outs < 2) { label = 'OUT'; text = name + ' is out.'; }
        if (steal14) moved.unshift(name + ' then steals second.');
        if (moved.length) text += ' ' + moved.join(' ');
      }
      if (scored.length && !(steals && running)) {
        var others = scored.filter(function (man) { return man !== batter; });
        if (others.length) {
          text += ' ' + others.map(function (man) { return man.card.name; }).join(', ') +
            (others.length === 1 ? ' scores.' : ' score.');
        }
      }
      if (res.outs) text += ' ' + G.outs + ' out.';
      if (G.outs < 3) text += baseText();
      shown.label = label;
      shown.text = text;
      G.say(text, isPA ? 'play' : 'steal');
      if (isPA) {
        bat().next = (bat().next + 1) % 9;
        closePA();
        G.balls = 0;
        G.strikes = 0;
        if (counting && o.batterSb && o.batter === 2 && G.outs < 3) {
          var seenNext = nextCount(found.text);
          G.balls = seenNext.balls;
          G.strikes = seenNext.strikes;
          notes.push('The next batter starts ' + G.balls + '-' + G.strikes + '.');
          shown.note = notes.join(' ');
        }
      }
    }

    G.canBunt = function () {
      return !G.over && !G.column2 && G.outs < 2 && G.bases.some(Boolean);
    };

    // the infield can come in with a runner on third and fewer than two out (bunts have their own chart)
    G.canInfield = function () {
      return !G.over && G.outs < 2 && !!G.bases[2] && !(G.column2 && G.column2.type === 'bunt');
    };

    G.act = function (type, die, plain, infieldIn) {
      if (G.over || (type !== 'swing' && type !== 'bunt')) throw new Error('cannot ' + type + ' now');
      if (G.column2) type = G.column2.type;            // a bunt that rolled a 0 is still a bunt
      else if (type === 'bunt' && !G.canBunt()) throw new Error('cannot bunt now');
      swingOrBunt(type, die, !plain, infieldIn);
      advance();
    };

    /* Run one action and keep its dice, for saving. */
    G.roll = function (type, die, infieldIn) {
      var used = [], drawnIn = !!infieldIn && type === 'swing' && G.canInfield();
      G.act(type, function () { var d = die(); used.push(d); return d; }, false, drawnIn);
      var action = { t: type, d: used, c: 1 };
      if (drawnIn) action.i = 1;
      return action;
    };

    startHalf();
    return G;
  }

  function replay(data, number, actions) {
    var game = create(data, number);
    actions.forEach(function (a) {
      var i = 0;
      game.act(a.t, function () {
        if (i >= a.d.length) throw new Error('saved game does not match');
        return a.d[i++];
      }, !a.c, !!a.i);
    });
    return game;
  }

  /* The finished game as DataEntry rows. */
  function resultRows(game) {
    var rows = [];
    game.sides.forEach(function (side) {
      side.lineup.forEach(function (b) {
        rows.push({ id: b.id, team: side.team, pos: b.pos, log: b.log, ip: null, er: null, dec: null });
      });
      var p = side.pitcher;
      rows.push({ id: p.id, team: side.team, pos: 'SP', log: '', ip: p.s.outs / 3, er: p.s.ER,
                  dec: p.decision.toLowerCase() });
    });
    return rows;
  }

  var api = { create: create, replay: replay, resultRows: resultRows, chartResult: chartResult,
              pitchOf: pitchOf, nextCount: nextCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Game = api;
})(this);
