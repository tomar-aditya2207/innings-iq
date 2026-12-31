import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { pool } from './db.js';

export function formatOvers(legalBalls) {
  const balls = Number(legalBalls || 0);
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export function getMaxOversPerBowler(oversLimit) {
  const overs = Number(oversLimit || 0);
  if (overs <= 0) return 0;
  return Math.max(1, Math.ceil(overs / 5));
}

export function generateCreatorToken() {
  return randomBytes(32).toString('hex');
}

export function hashCreatorToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

export function verifyCreatorToken(providedToken, storedHash) {
  if (!providedToken || !storedHash) return false;
  try {
    const providedBuf = Buffer.from(hashCreatorToken(providedToken), 'hex');
    const storedBuf = Buffer.from(String(storedHash), 'hex');
    if (providedBuf.length !== storedBuf.length) return false;
    return timingSafeEqual(providedBuf, storedBuf);
  } catch {
    return false;
  }
}

export function stripSensitiveMatchFields(matchRow) {
  if (!matchRow) return null;
  const { creator_token_hash, ...safeMatch } = matchRow;
  return {
    ...safeMatch,
    isProtected: Boolean(creator_token_hash)
  };
}

function makeShortName(teamName) {
  const cleaned = String(teamName || '')
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, '');
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join('')
      .slice(0, 4)
      .toUpperCase();
  }
  return (cleaned.slice(0, 3) || 'TM').toUpperCase();
}

export const NON_BOWLER_OUTS = [
  'Run Out',
  'Obstructing the Field',
  'Hit the Ball Twice',
  'Timed Out',
  'Retired Out'
];

export function isBowlerWicket(wicketType) {
  return ['Bowled', 'Caught', 'LBW', 'Stumped', 'Hit Wicket'].includes(wicketType);
}

export function formatDismissalText(d, bowlerName, primaryFielder, secondaryFielder) {
  const wType = d.wicket_type || 'Caught';
  const f1 = primaryFielder || d.fielder_name_override || null;
  const f2 = secondaryFielder || null;
  const isWk = Boolean(d.is_keeper_dismissal);

  switch (wType) {
    case 'Bowled':
      return `b ${bowlerName}`;
    case 'LBW':
      return `lbw b ${bowlerName}`;
    case 'Hit Wicket':
      return `hit wicket b ${bowlerName}`;
    case 'Caught': {
      if (d.fielder_id && Number(d.fielder_id) === Number(d.bowler_id)) {
        return `c & b ${bowlerName}`;
      }
      if (f1) {
        return `c ${isWk ? `†${f1}` : f1} b ${bowlerName}`;
      }
      return `c b ${bowlerName}`;
    }
    case 'Stumped':
      return f1 ? `st †${f1} b ${bowlerName}` : `st b ${bowlerName}`;
    case 'Run Out': {
      if (f1 && f2 && f1 !== f2) return `run out (${f1}/${f2})`;
      if (f1) return `run out (${f1})`;
      return 'run out';
    }
    case 'Obstructing the Field':
      return 'obstructing the field';
    case 'Hit the Ball Twice':
      return 'hit the ball twice';
    case 'Timed Out':
      return 'timed out';
    case 'Retired Out':
      return 'retired out';
    case 'Retired Hurt':
      return 'retired - not out';
    default:
      return `${String(wType).toLowerCase()} (${bowlerName})`;
  }
}

export function computeActiveCrease(last, totalLegalBalls) {
  if (!last) return null;

  const eventType = last.event_type || 'DELIVERY';
  if (eventType === 'PENALTY') {
    return {
      strikerId: last.striker_id,
      nonStrikerId: last.non_striker_id,
      bowlerId: last.bowler_id,
      overCompleted: false,
      retiredSlot: null
    };
  }

  let striker = last.striker_id;
  let nonStriker = last.non_striker_id;

  const swapEnds = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

  if (eventType === 'RETIRED_HURT' || eventType === 'RETIRED_OUT') {
    const outId = Number(last.dismissed_player_id || last.striker_id);
    let retiredSlot = null;
    if (Number(striker) === outId) {
      striker = null;
      retiredSlot = 'striker';
    } else if (Number(nonStriker) === outId) {
      nonStriker = null;
      retiredSlot = 'nonStriker';
    }
    return {
      strikerId: striker,
      nonStrikerId: nonStriker,
      bowlerId: last.bowler_id,
      overCompleted: false,
      retiredSlot
    };
  }

  if (eventType === 'RETIRED_RETURN') {
    return {
      strikerId: striker,
      nonStrikerId: nonStriker,
      bowlerId: last.bowler_id,
      overCompleted: false,
      retiredSlot: null
    };
  }

  const extraType = last.extra_type || 'NONE';
  const isLegal = extraType !== 'WIDE' && extraType !== 'NO_BALL';
  const runsOffBat = Number(last.runs_off_bat || 0);
  const extraRuns = Number(last.extra_runs || 0);

  let crossingRuns = 0;
  if (extraType === 'WIDE' || extraType === 'NO_BALL') {
    crossingRuns = Math.max(0, extraRuns - 1) + runsOffBat;
  } else if (extraType === 'BYE' || extraType === 'LEG_BYE') {
    crossingRuns = extraRuns;
  } else {
    crossingRuns = runsOffBat;
  }

  const isWicket = Boolean(last.is_wicket);
  const wicketType = last.wicket_type || 'Caught';
  const dismissedId = Number(last.dismissed_player_id || last.striker_id);

  if (isWicket && wicketType !== 'Run Out') {
    const surviving =
      Number(last.striker_id) === dismissedId ? last.non_striker_id : last.striker_id;
    striker = null;
    nonStriker = surviving;
  } else {
    if (crossingRuns % 2 === 1) swapEnds();
    if (isWicket) {
      if (Number(striker) === dismissedId) striker = null;
      else if (Number(nonStriker) === dismissedId) nonStriker = null;
    }
  }

  const overCompleted = isLegal && Number(totalLegalBalls) > 0 && Number(totalLegalBalls) % 6 === 0;
  if (overCompleted) swapEnds();

  return {
    strikerId: striker,
    nonStrikerId: nonStriker,
    bowlerId: last.bowler_id,
    overCompleted,
    retiredSlot: null
  };
}

export function computeFreeHitPending(deliveriesDesc) {
  if (!Array.isArray(deliveriesDesc) || deliveriesDesc.length === 0) return false;
  for (const d of deliveriesDesc) {
    const ev = d.event_type || 'DELIVERY';
    if (ev !== 'DELIVERY') continue;
    const ext = d.extra_type || 'NONE';
    if (ext === 'NO_BALL') return true;
    if (ext === 'WIDE') continue;
    return false;
  }
  return false;
}

function buildResultText(matchRow, inn1, inn2, inn2MaxWickets) {
  if (!inn1 || !inn2) return null;
  const r1 = Number(inn1.total_runs || 0);
  const r2 = Number(inn2.total_runs || 0);
  const t1Name = inn1.batting_team_name || matchRow.team_a_name;
  const t2Name = inn2.batting_team_name || matchRow.team_b_name;

  if (r2 > r1) {
    const wktsLeft = Math.max(1, inn2MaxWickets - Number(inn2.wickets || 0));
    const maxBalls = Number(matchRow.overs_limit || 0) * 6;
    const ballsLeft = Math.max(0, maxBalls - Number(inn2.legal_balls || 0));
    const wLabel = wktsLeft === 1 ? 'wicket' : 'wickets';
    const bLabel = ballsLeft === 1 ? 'ball' : 'balls';
    return `${t2Name} won by ${wktsLeft} ${wLabel} (${ballsLeft} ${bLabel} left)`;
  }
  if (r1 > r2) {
    const diff = r1 - r2;
    const rLabel = diff === 1 ? 'run' : 'runs';
    return `${t1Name} won by ${diff} ${rLabel}`;
  }
  return 'Match tied';
}

export function computePlayerOfTheMatch(scorecards, allDeliveriesByInnings, winningTeamId) {
  const stats = new Map();
  const ensure = (id, name, teamId) => {
    const key = Number(id);
    if (!key) return null;
    if (!stats.has(key)) {
      stats.set(key, {
        playerId: key,
        name: name || `Player #${key}`,
        teamId: Number(teamId || 0),
        runs: 0,
        fours: 0,
        sixes: 0,
        wickets: 0,
        maidens: 0,
        bowledOrLbw: 0,
        catches: 0,
        runOuts: 0,
        stumpings: 0,
        bestRuns: 0,
        bestWkts: 0,
        bestBowlRuns: 0
      });
    }
    return stats.get(key);
  };

  for (const sc of scorecards) {
    for (const b of sc.batting) {
      const s = ensure(b.playerId, b.name, sc.battingTeamId);
      if (!s) continue;
      s.runs += b.runs;
      s.fours += b.fours;
      s.sixes += b.sixes;
      if (b.runs > s.bestRuns) s.bestRuns = b.runs;
    }
    for (const bw of sc.bowling) {
      const s = ensure(bw.playerId, bw.name, sc.bowlingTeamId);
      if (!s) continue;
      s.wickets += bw.wickets;
      s.maidens += bw.maidens;
      if (bw.wickets > s.bestWkts || (bw.wickets === s.bestWkts && bw.runs < s.bestBowlRuns)) {
        s.bestWkts = bw.wickets;
        s.bestBowlRuns = bw.runs;
      }
    }

    const delList = allDeliveriesByInnings.get(sc.inningsId) || [];
    for (const d of delList) {
      if (!d.is_wicket) continue;
      const wType = d.wicket_type || '';
      if (wType === 'Bowled' || wType === 'LBW') {
        const bw = ensure(d.bowler_id, d.bowler_name, sc.bowlingTeamId);
        if (bw) bw.bowledOrLbw += 1;
      }
      if (wType === 'Caught' && d.fielder_id) {
        const f = ensure(d.fielder_id, d.fielder_name, sc.bowlingTeamId);
        if (f) f.catches += 1;
      } else if (wType === 'Stumped' && d.fielder_id) {
        const f = ensure(d.fielder_id, d.fielder_name, sc.bowlingTeamId);
        if (f) f.stumpings += 1;
      } else if (wType === 'Run Out' && d.fielder_id) {
        const f = ensure(d.fielder_id, d.fielder_name, sc.bowlingTeamId);
        if (f) f.runOuts += 1;
      }
    }
  }

  let best = null;
  for (const s of stats.values()) {
    let pts = s.runs * 1.0 + s.fours * 1.0 + s.sixes * 2.0;
    if (s.runs >= 100) pts += 16;
    else if (s.runs >= 50) pts += 8;
    else if (s.runs >= 30) pts += 4;

    pts += s.wickets * 25.0 + s.maidens * 12.0 + s.bowledOrLbw * 4.0;
    if (s.wickets >= 5) pts += 16;
    else if (s.wickets >= 4) pts += 8;
    else if (s.wickets >= 3) pts += 4;

    pts += s.catches * 8.0 + s.runOuts * 10.0 + s.stumpings * 12.0;
    if (winningTeamId && s.teamId === Number(winningTeamId)) pts += 5.0;

    const parts = [];
    if (s.runs > 0) parts.push(`${s.runs} runs`);
    if (s.wickets > 0) parts.push(`${s.wickets}/${s.bestBowlRuns}`);
    if (s.maidens > 0) parts.push(`${s.maidens}m`);
    if (s.catches > 0) parts.push(`${s.catches}c`);
    const summary = `${parts.join(', ') || 'Impact'} • ${pts.toFixed(1)} pts`;

    const candidate = { ...s, points: Number(pts.toFixed(1)), summary };
    if (
      !best ||
      candidate.points > best.points ||
      (candidate.points === best.points && candidate.runs > best.runs) ||
      (candidate.points === best.points &&
        candidate.runs === best.runs &&
        candidate.wickets > best.wickets)
    ) {
      best = candidate;
    }
  }

  return best;
}

export async function getMatchCreatorHash(matchId) {
  const [[row]] = await pool.query(
    'SELECT id, creator_token_hash FROM matches WHERE id = ?',
    [matchId]
  );
  return row || null;
}

export async function getInningsMatchId(inningsId) {
  const [[row]] = await pool.query('SELECT match_id FROM innings WHERE id = ?', [inningsId]);
  return row?.match_id ?? null;
}

export async function createCustomMatch({
  title,
  groundId,
  customGround,
  oversLimit,
  teamA,
  teamB
}) {
  const teamAName = String(teamA?.name || '').trim();
  const teamBName = String(teamB?.name || '').trim();
  const teamACount = Number(teamA?.playerCount || 0);
  const teamBCount = Number(teamB?.playerCount || 0);
  const teamAPlayers = Array.isArray(teamA?.players)
    ? teamA.players.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const teamBPlayers = Array.isArray(teamB?.players)
    ? teamB.players.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const overs = Number(oversLimit || 0);

  if (!teamAName || !teamBName) {
    throw Object.assign(new Error('Both team names are required.'), { status: 400 });
  }
  if (teamAName.toLowerCase() === teamBName.toLowerCase()) {
    throw Object.assign(new Error('Please enter two different team names.'), { status: 400 });
  }
  if (!Number.isInteger(teamACount) || teamACount < 2 || teamACount > 15) {
    throw Object.assign(new Error('Team 1 player count must be between 2 and 15.'), { status: 400 });
  }
  if (!Number.isInteger(teamBCount) || teamBCount < 2 || teamBCount > 15) {
    throw Object.assign(new Error('Team 2 player count must be between 2 and 15.'), { status: 400 });
  }
  if (teamAPlayers.length !== teamACount) {
    throw Object.assign(
      new Error(`Please enter all ${teamACount} player names for ${teamAName}.`),
      { status: 400 }
    );
  }
  if (teamBPlayers.length !== teamBCount) {
    throw Object.assign(
      new Error(`Please enter all ${teamBCount} player names for ${teamBName}.`),
      { status: 400 }
    );
  }
  if (!Number.isInteger(overs) || overs < 1 || overs > 50) {
    throw Object.assign(new Error('Overs must be a whole number between 1 and 50.'), { status: 400 });
  }

  const finalTitle = String(title || '').trim() || `${teamAName} vs ${teamBName}`;
  const creatorToken = generateCreatorToken();
  const creatorTokenHash = hashCreatorToken(creatorToken);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    let resolvedGroundId = groundId ? Number(groundId) : null;
    if (customGround?.name) {
      const gName = String(customGround.name).trim();
      const gCity = String(customGround.city || 'Bhopal').trim();
      const [existingGround] = await conn.query(
        'SELECT id FROM grounds WHERE LOWER(name) = LOWER(?) AND LOWER(city) = LOWER(?) LIMIT 1',
        [gName, gCity]
      );
      if (existingGround.length > 0) {
        resolvedGroundId = existingGround[0].id;
      } else {
        const [insGround] = await conn.query(
          'INSERT INTO grounds (name, city) VALUES (?, ?)',
          [gName, gCity]
        );
        resolvedGroundId = insGround.insertId;
      }
    }

    const [teamARes] = await conn.query(
      'INSERT INTO teams (name, short_name) VALUES (?, ?)',
      [teamAName, makeShortName(teamAName)]
    );
    const teamAId = teamARes.insertId;

    const [teamBRes] = await conn.query(
      'INSERT INTO teams (name, short_name) VALUES (?, ?)',
      [teamBName, makeShortName(teamBName)]
    );
    const teamBId = teamBRes.insertId;

    for (const fullName of teamAPlayers) {
      const [pRes] = await conn.query(
        'INSERT INTO players (team_id, full_name, role) VALUES (?, ?, ?)',
        [teamAId, fullName, 'All-Rounder']
      );
      await conn.query('INSERT INTO player_career_stats (player_id) VALUES (?)', [pRes.insertId]);
    }

    for (const fullName of teamBPlayers) {
      const [pRes] = await conn.query(
        'INSERT INTO players (team_id, full_name, role) VALUES (?, ?, ?)',
        [teamBId, fullName, 'All-Rounder']
      );
      await conn.query('INSERT INTO player_career_stats (player_id) VALUES (?)', [pRes.insertId]);
    }

    const [matchRes] = await conn.query(
      `INSERT INTO matches (title, ground_id, team_a_id, team_b_id, overs_limit, creator_token_hash)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [finalTitle, resolvedGroundId, teamAId, teamBId, overs, creatorTokenHash]
    );

    await conn.commit();
    return { id: matchRes.insertId, creatorToken, teamAId, teamBId };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getMatchState(matchId) {
  const [[rawMatch]] = await pool.query(
    `SELECT m.*, g.name AS ground_name, g.city AS ground_city,
            ta.name AS team_a_name, ta.short_name AS team_a_short,
            tb.name AS team_b_name, tb.short_name AS team_b_short
     FROM matches m
     LEFT JOIN grounds g ON g.id = m.ground_id
     JOIN teams ta ON ta.id = m.team_a_id
     JOIN teams tb ON tb.id = m.team_b_id
     WHERE m.id = ?`,
    [matchId]
  );
  if (!rawMatch) return null;

  const match = stripSensitiveMatchFields(rawMatch);

  const [innings] = await pool.query(
    `SELECT i.*, bt.name AS batting_team_name, bt.short_name AS batting_short,
            bw.name AS bowling_team_name, bw.short_name AS bowling_short
     FROM innings i
     JOIN teams bt ON bt.id = i.batting_team_id
     JOIN teams bw ON bw.id = i.bowling_team_id
     WHERE i.match_id = ?
     ORDER BY i.innings_number ASC`,
    [matchId]
  );

  const currentInnings = innings[innings.length - 1] || null;
  let recentDeliveries = [];
  let activeCrease = null;
  let inningsMeta = null;

  const scorecards = [];
  const allDeliveriesByInnings = new Map();

  for (const inn of innings) {
    const [allDeliveries] = await pool.query(
      `SELECT d.*,
              s.full_name AS striker_name,
              ns.full_name AS non_striker_name,
              b.full_name AS bowler_name,
              pd.full_name AS dismissed_name,
              f1.full_name AS fielder_name,
              f2.full_name AS secondary_fielder_name
       FROM deliveries d
       JOIN players s ON s.id = d.striker_id
       JOIN players ns ON ns.id = d.non_striker_id
       JOIN players b ON b.id = d.bowler_id
       LEFT JOIN players pd ON pd.id = d.dismissed_player_id
       LEFT JOIN players f1 ON f1.id = d.fielder_id
       LEFT JOIN players f2 ON f2.id = d.secondary_fielder_id
       WHERE d.innings_id = ?
       ORDER BY d.id ASC`,
      [inn.id]
    );
    allDeliveriesByInnings.set(inn.id, allDeliveries);

    const [battingRoster] = await pool.query(
      'SELECT id, full_name FROM players WHERE team_id = ? ORDER BY id ASC',
      [inn.batting_team_id]
    );

    const batterMap = new Map();
    const ensureBatter = (id, name) => {
      const key = Number(id);
      if (!batterMap.has(key)) {
        batterMap.set(key, {
          playerId: key,
          name,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          status: 'batting',
          isOut: false,
          isRetiredHurt: false
        });
      }
      return batterMap.get(key);
    };

    const bowlerMap = new Map();
    const ensureBowler = (id, name) => {
      const key = Number(id);
      if (!bowlerMap.has(key)) {
        bowlerMap.set(key, {
          playerId: key,
          name,
          legalBalls: 0,
          maidens: 0,
          runs: 0,
          wickets: 0
        });
      }
      return bowlerMap.get(key);
    };

    const overBuckets = new Map();
    const extras = { b: 0, lb: 0, w: 0, nb: 0, p: 0, total: 0 };
    const fallOfWickets = [];
    const retiredHurtSet = new Set();

    let runningTotal = 0;
    let runningLegalBalls = 0;
    let runningWickets = 0;
    let partnershipRuns = 0;
    let partnershipBalls = 0;

    for (const d of allDeliveries) {
      const eventType = d.event_type || 'DELIVERY';
      const extraType = d.extra_type || 'NONE';
      const runsOffBat = Number(d.runs_off_bat || 0);
      const extraRuns = Number(d.extra_runs || 0);

      if (eventType === 'PENALTY') {
        extras.p += extraRuns;
        extras.total += extraRuns;
        runningTotal += extraRuns;
        continue;
      }

      if (eventType === 'RETIRED_HURT') {
        const retId = Number(d.dismissed_player_id || d.striker_id);
        const retName = d.dismissed_name || d.striker_name;
        const b = ensureBatter(retId, retName);
        b.isRetiredHurt = true;
        b.status = inn.is_completed ? 'retired - not out' : 'retired hurt';
        retiredHurtSet.add(retId);
        partnershipRuns = 0;
        partnershipBalls = 0;
        continue;
      }

      if (eventType === 'RETIRED_OUT') {
        const retId = Number(d.dismissed_player_id || d.striker_id);
        const retName = d.dismissed_name || d.striker_name;
        const b = ensureBatter(retId, retName);
        b.isOut = true;
        b.isRetiredHurt = false;
        b.status = 'retired out';
        retiredHurtSet.delete(retId);
        runningWickets += 1;
        fallOfWickets.push({
          wicketNumber: runningWickets,
          score: runningTotal,
          batterName: retName,
          overs: formatOvers(runningLegalBalls)
        });
        partnershipRuns = 0;
        partnershipBalls = 0;
        continue;
      }

      if (eventType === 'RETIRED_RETURN') {
        const retId = Number(d.dismissed_player_id || d.striker_id);
        const retName = d.dismissed_name || d.striker_name;
        const b = ensureBatter(retId, retName);
        b.isRetiredHurt = false;
        b.status = 'batting';
        retiredHurtSet.delete(retId);
        continue;
      }

      const isLegal = extraType !== 'WIDE' && extraType !== 'NO_BALL';
      const totalAdded = runsOffBat + extraRuns;
      runningTotal += totalAdded;
      if (isLegal) runningLegalBalls += 1;
      partnershipRuns += totalAdded;
      if (isLegal) partnershipBalls += 1;

      const batter = ensureBatter(d.striker_id, d.striker_name);
      ensureBatter(d.non_striker_id, d.non_striker_name);
      if (extraType !== 'WIDE') batter.balls += 1;
      batter.runs += runsOffBat;
      if (runsOffBat === 4) batter.fours += 1;
      if (runsOffBat === 6) batter.sixes += 1;

      if (extraType === 'WIDE') extras.w += extraRuns;
      else if (extraType === 'NO_BALL') extras.nb += extraRuns;
      else if (extraType === 'BYE') extras.b += extraRuns;
      else if (extraType === 'LEG_BYE') extras.lb += extraRuns;
      extras.total += extraRuns;

      const bowler = ensureBowler(d.bowler_id, d.bowler_name);
      if (isLegal) bowler.legalBalls += 1;
      if (extraType !== 'BYE' && extraType !== 'LEG_BYE') {
        bowler.runs += runsOffBat + extraRuns;
      }

      const overKey = `${d.bowler_id}:${d.over_number}`;
      if (!overBuckets.has(overKey)) {
        overBuckets.set(overKey, {
          bowlerId: Number(d.bowler_id),
          legalBalls: 0,
          bowlerRuns: 0,
          disqualified: false
        });
      }
      const ob = overBuckets.get(overKey);
      if (!isLegal) {
        ob.disqualified = true;
      } else {
        ob.legalBalls += 1;
        if (extraType !== 'BYE' && extraType !== 'LEG_BYE') {
          ob.bowlerRuns += runsOffBat + extraRuns;
        }
      }

      if (d.is_wicket) {
        const outId = Number(d.dismissed_player_id || d.striker_id);
        const outName = d.dismissed_name || d.striker_name;
        const outBatter = ensureBatter(outId, outName);
        outBatter.isOut = true;
        outBatter.isRetiredHurt = false;
        outBatter.status = formatDismissalText(
          d,
          d.bowler_name,
          d.fielder_name,
          d.secondary_fielder_name
        );
        retiredHurtSet.delete(outId);

        if (isBowlerWicket(d.wicket_type || 'Caught')) {
          bowler.wickets += 1;
        }

        runningWickets += 1;
        fallOfWickets.push({
          wicketNumber: runningWickets,
          score: runningTotal,
          batterName: outName,
          overs: formatOvers(runningLegalBalls)
        });
        partnershipRuns = 0;
        partnershipBalls = 0;
      }
    }

    for (const ob of overBuckets.values()) {
      if (!ob.disqualified && ob.legalBalls === 6 && ob.bowlerRuns === 0) {
        const bw = bowlerMap.get(ob.bowlerId);
        if (bw) bw.maidens += 1;
      }
    }

    const batting = Array.from(batterMap.values()).map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? ((b.runs * 100) / b.balls).toFixed(2) : '0.00'
    }));

    const yetToBat = battingRoster
      .filter((p) => !batterMap.has(Number(p.id)))
      .map((p) => p.full_name);

    const bowling = Array.from(bowlerMap.values()).map((bw) => ({
      ...bw,
      overs: formatOvers(bw.legalBalls),
      economy: bw.legalBalls > 0 ? ((bw.runs * 6) / bw.legalBalls).toFixed(2) : '0.00'
    }));

    scorecards.push({
      inningsId: inn.id,
      inningsNumber: inn.innings_number,
      battingTeamId: inn.batting_team_id,
      bowlingTeamId: inn.bowling_team_id,
      battingTeamName: inn.batting_team_name,
      battingShort: inn.batting_short,
      totalRuns: inn.total_runs,
      wickets: inn.wickets,
      overs: formatOvers(inn.legal_balls),
      runRate: inn.legal_balls > 0 ? ((inn.total_runs * 6) / inn.legal_balls).toFixed(2) : '0.00',
      batting,
      extras,
      yetToBat,
      bowling,
      fallOfWickets,
      currentPartnership: { runs: partnershipRuns, balls: partnershipBalls },
      retiredHurtPlayerIds: Array.from(retiredHurtSet)
    });
  }

  if (currentInnings) {
    const currentAll = allDeliveriesByInnings.get(currentInnings.id) || [];
    recentDeliveries = currentAll.slice(-18).reverse();
    activeCrease = computeActiveCrease(recentDeliveries[0], currentInnings.legal_balls);

    const [[batTeamCountRow]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM players WHERE team_id = ?',
      [currentInnings.batting_team_id]
    );
    const battingTeamSize = Number(batTeamCountRow?.cnt || 11);
    const maxWickets = Math.max(1, battingTeamSize - 1);

    const dismissedPlayerIds = [];
    const retiredHurtPlayerIds = [];
    const currentSc = scorecards[scorecards.length - 1];
    if (currentSc) {
      for (const b of currentSc.batting) {
        if (b.isOut) dismissedPlayerIds.push(Number(b.playerId));
        if (b.isRetiredHurt) retiredHurtPlayerIds.push(Number(b.playerId));
      }
    }

    const availableBattersCount = battingRosterSafeCount(
      battingTeamSize,
      dismissedPlayerIds,
      retiredHurtPlayerIds
    );

    const bowlerLegalBalls = {};
    if (currentSc) {
      for (const bw of currentSc.bowling) {
        bowlerLegalBalls[Number(bw.playerId)] = Number(bw.legalBalls || 0);
      }
    }

    const lastDelivery = recentDeliveries[0] || null;
    const isFreeHit = !currentInnings.is_completed && computeFreeHitPending(recentDeliveries);
    const lastOverBowlerId =
      activeCrease?.overCompleted && lastDelivery ? Number(lastDelivery.bowler_id) : null;

    inningsMeta = {
      battingTeamSize,
      maxWickets,
      maxOversPerBowler: getMaxOversPerBowler(rawMatch.overs_limit),
      dismissedPlayerIds,
      retiredHurtPlayerIds,
      availableBattersCount,
      canCompleteFromRetirements:
        !currentInnings.is_completed &&
        availableBattersCount === 0 &&
        retiredHurtPlayerIds.length > 0,
      bowlerLegalBalls,
      lastOverBowlerId,
      isCompleted: Boolean(currentInnings.is_completed),
      needsNextBatter:
        !currentInnings.is_completed &&
        lastDelivery &&
        (Boolean(lastDelivery.is_wicket) ||
          lastDelivery.event_type === 'RETIRED_HURT' ||
          lastDelivery.event_type === 'RETIRED_OUT') &&
        currentInnings.wickets < maxWickets &&
        availableBattersCount > 0,
      needsNextBowler: !currentInnings.is_completed && Boolean(activeCrease?.overCompleted),
      isFreeHit
    };
  }

  let resultText = match.result_text || null;
  let pom = match.pom_player_id
    ? {
        playerId: match.pom_player_id,
        points: match.pom_points,
        summary: match.pom_summary
      }
    : null;

  if (match.status === 'COMPLETED' && innings.length >= 2) {
    const inn1 = innings[0];
    const inn2 = innings[1];
    const [[bat2Row]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM players WHERE team_id = ?',
      [inn2.batting_team_id]
    );
    const inn2MaxWkts = Math.max(1, Number(bat2Row?.cnt || 11) - 1);
    if (!resultText) resultText = buildResultText(rawMatch, inn1, inn2, inn2MaxWkts);

    const winnerTeamId =
      Number(inn2.total_runs) > Number(inn1.total_runs)
        ? inn2.batting_team_id
        : Number(inn1.total_runs) > Number(inn2.total_runs)
          ? inn1.batting_team_id
          : null;
    const computedPom = computePlayerOfTheMatch(scorecards, allDeliveriesByInnings, winnerTeamId);
    if (computedPom) pom = computedPom;
  }

  return {
    match: { ...match, result_text: resultText },
    innings: innings.map((inn) => ({ ...inn, overs: formatOvers(inn.legal_balls) })),
    currentInnings: currentInnings
      ? { ...currentInnings, overs: formatOvers(currentInnings.legal_balls) }
      : null,
    recentDeliveries,
    activeCrease,
    inningsMeta,
    scorecards,
    playerOfTheMatch: pom
  };
}

function battingTeamSafeCount(teamSize, dismissedIds, retiredHurtIds) {
  const unavailable = new Set([
    ...dismissedIds.map(Number),
    ...retiredHurtIds.map(Number)
  ]);
  return Math.max(0, Number(teamSize || 0) - unavailable.size);
}

const battingRosterSafeCount = battingTeamSafeCount;

export async function startInnings({ matchId, battingTeamId, bowlingTeamId }) {
  const [existing] = await pool.query(
    'SELECT * FROM innings WHERE match_id = ? ORDER BY innings_number ASC',
    [matchId]
  );
  const nextNumber = existing.length + 1;
  const targetRuns = nextNumber === 2 ? existing[0].total_runs + 1 : null;

  await pool.query(
    'UPDATE innings SET is_completed = TRUE WHERE match_id = ? AND is_completed = FALSE',
    [matchId]
  );
  const [result] = await pool.query(
    `INSERT INTO innings (match_id, innings_number, batting_team_id, bowling_team_id, target_runs)
     VALUES (?, ?, ?, ?, ?)`,
    [matchId, nextNumber, battingTeamId, bowlingTeamId, targetRuns]
  );
  await pool.query("UPDATE matches SET status = 'LIVE' WHERE id = ?", [matchId]);
  return result.insertId;
}

export async function recordBall({
  inningsId,
  strikerId,
  nonStrikerId,
  bowlerId,
  runsOffBat = 0,
  extraType = 'NONE',
  extraRuns = 0,
  isWicket = false,
  wicketType = null,
  dismissedPlayerId = null,
  fielderId = null,
  secondaryFielderId = null,
  fielderNameOverride = null,
  isKeeperDismissal = false
}) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!inn) throw new Error('Innings not found');
    if (inn.is_completed) {
      throw Object.assign(new Error('This innings is already completed.'), { status: 400 });
    }

    const [[matchRow]] = await conn.query('SELECT * FROM matches WHERE id = ?', [inn.match_id]);
    const [[batCountRow]] = await conn.query(
      'SELECT COUNT(*) AS cnt FROM players WHERE team_id = ?',
      [inn.batting_team_id]
    );
    const maxWickets = Math.max(1, Number(batCountRow?.cnt || 11) - 1);
    const maxOversPerBowler = getMaxOversPerBowler(matchRow?.overs_limit || 10);

    const [dismissedCheck] = await conn.query(
      `SELECT dismissed_player_id FROM deliveries
       WHERE innings_id = ? AND is_wicket = 1 AND dismissed_player_id IN (?, ?) LIMIT 1`,
      [inningsId, Number(strikerId), Number(nonStrikerId)]
    );
    if (dismissedCheck.length > 0) {
      throw Object.assign(new Error('A dismissed batter cannot bat again in this innings.'), {
        status: 400
      });
    }

    const [[bowlerBallsRow]] = await conn.query(
      `SELECT SUM(CASE WHEN event_type = 'DELIVERY' AND extra_type NOT IN ('WIDE', 'NO_BALL') THEN 1 ELSE 0 END) AS legal_balls
       FROM deliveries WHERE innings_id = ? AND bowler_id = ?`,
      [inningsId, Number(bowlerId)]
    );
    const bowlerBallsSoFar = Number(bowlerBallsRow?.legal_balls || 0);
    if (bowlerBallsSoFar >= maxOversPerBowler * 6) {
      throw Object.assign(
        new Error(`This bowler has already completed the maximum ${maxOversPerBowler} over(s).`),
        { status: 400 }
      );
    }

    const [[lastDel]] = await conn.query(
      `SELECT bowler_id, extra_type FROM deliveries
       WHERE innings_id = ? AND event_type = 'DELIVERY'
       ORDER BY id DESC LIMIT 1`,
      [inningsId]
    );
    const lastWasLegal =
      lastDel && lastDel.extra_type !== 'WIDE' && lastDel.extra_type !== 'NO_BALL';
    const overJustEnded = lastWasLegal && inn.legal_balls > 0 && inn.legal_balls % 6 === 0;
    if (overJustEnded && Number(lastDel.bowler_id) === Number(bowlerId)) {
      throw Object.assign(
        new Error('A bowler cannot bowl two consecutive overs. Please select another bowler.'),
        { status: 400 }
      );
    }

    const [recentForFh] = await conn.query(
      'SELECT event_type, extra_type FROM deliveries WHERE innings_id = ? ORDER BY id DESC LIMIT 20',
      [inningsId]
    );
    const isFreeHitBall = computeFreeHitPending(recentForFh);
    const fhAllowedOuts = ['Run Out', 'Obstructing the Field', 'Hit the Ball Twice'];
    if (isFreeHitBall && isWicket) {
      const chosenType = wicketType || 'Caught';
      if (!fhAllowedOuts.includes(chosenType)) {
        throw Object.assign(
          new Error(
            `Free Hit active! Cannot be out ${chosenType}. Only Run Out, Obstructing the Field, or Hit the Ball Twice are allowed.`
          ),
          { status: 400 }
        );
      }
    }

    const batRuns = Number(runsOffBat) || 0;
    const extRuns = Number(extraRuns) || 0;
    const isLegal = extraType !== 'WIDE' && extraType !== 'NO_BALL';
    const nextLegalBalls = inn.legal_balls + (isLegal ? 1 : 0);
    const overNumber = Math.floor(inn.legal_balls / 6);
    const ballInOver = (inn.legal_balls % 6) + (isLegal ? 1 : 0);
    const totalAdded = batRuns + extRuns;
    const wicketsAdded = isWicket ? 1 : 0;

    await conn.query(
      `INSERT INTO deliveries
       (innings_id, event_type, over_number, ball_in_over, striker_id, non_striker_id, bowler_id,
        runs_off_bat, extra_type, extra_runs, is_wicket, wicket_type, dismissed_player_id,
        fielder_id, secondary_fielder_id, fielder_name_override, is_keeper_dismissal, is_free_hit)
       VALUES (?, 'DELIVERY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        inningsId,
        overNumber,
        ballInOver,
        strikerId,
        nonStrikerId,
        bowlerId,
        batRuns,
        extraType,
        extRuns,
        isWicket ? 1 : 0,
        isWicket ? wicketType || 'Caught' : null,
        isWicket ? dismissedPlayerId || strikerId : null,
        isWicket && fielderId ? Number(fielderId) : null,
        isWicket && secondaryFielderId ? Number(secondaryFielderId) : null,
        isWicket && fielderNameOverride ? String(fielderNameOverride).trim() : null,
        isWicket && isKeeperDismissal ? 1 : 0,
        isFreeHitBall ? 1 : 0
      ]
    );

    await conn.query(
      'UPDATE innings SET total_runs = total_runs + ?, wickets = wickets + ?, legal_balls = ? WHERE id = ?',
      [totalAdded, wicketsAdded, nextLegalBalls, inningsId]
    );

    const nextWickets = inn.wickets + wicketsAdded;
    const nextRuns = inn.total_runs + totalAdded;
    const maxLegalBalls = Number(matchRow?.overs_limit || 0) * 6;
    const isAllOut = nextWickets >= maxWickets;
    const isOversDone = maxLegalBalls > 0 && nextLegalBalls >= maxLegalBalls;
    const isTargetChased = inn.target_runs != null && nextRuns >= Number(inn.target_runs);

    if (isAllOut || isOversDone || isTargetChased) {
      await conn.query('UPDATE innings SET is_completed = TRUE WHERE id = ?', [inningsId]);
      if (inn.innings_number >= 2) {
        await conn.query("UPDATE matches SET status = 'COMPLETED' WHERE id = ?", [inn.match_id]);
      }
    }

    const ballFaced = extraType === 'WIDE' ? 0 : 1;
    await conn.query(
      `UPDATE player_career_stats
       SET runs_scored = runs_scored + ?,
           balls_faced = balls_faced + ?,
           fours = fours + ?,
           sixes = sixes + ?
       WHERE player_id = ?`,
      [batRuns, ballFaced, batRuns === 4 ? 1 : 0, batRuns === 6 ? 1 : 0, strikerId]
    );

    const bowlerRuns = extraType === 'BYE' || extraType === 'LEG_BYE' ? 0 : totalAdded;
    const bowlerWicket = isWicket && isBowlerWicket(wicketType || 'Caught') ? 1 : 0;
    await conn.query(
      `UPDATE player_career_stats
       SET balls_bowled = balls_bowled + ?,
           runs_conceded = runs_conceded + ?,
           wickets_taken = wickets_taken + ?
       WHERE player_id = ?`,
      [isLegal ? 1 : 0, bowlerRuns, bowlerWicket, bowlerId]
    );

    await conn.commit();

    if ((isAllOut || isOversDone || isTargetChased) && inn.innings_number >= 2) {
      const state = await getMatchState(inn.match_id);
      if (state?.match?.result_text || state?.playerOfTheMatch) {
        await pool.query(
          `UPDATE matches
           SET result_text = ?, pom_player_id = ?, pom_points = ?, pom_summary = ?
           WHERE id = ?`,
          [
            state.match.result_text || null,
            state.playerOfTheMatch?.playerId || null,
            state.playerOfTheMatch?.points ?? null,
            state.playerOfTheMatch?.summary || null,
            inn.match_id
          ]
        );
      }
    }

    return inn.match_id;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function recordPenaltyRuns({
  inningsId,
  strikerId,
  nonStrikerId,
  bowlerId,
  runs = 5,
  awardedTo = 'BATTING'
}) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!inn) throw new Error('Innings not found');
    if (inn.is_completed) {
      throw Object.assign(new Error('This innings is already completed.'), { status: 400 });
    }
    const penalty = Number(runs) || 5;
    await conn.query(
      `INSERT INTO deliveries
       (innings_id, event_type, over_number, ball_in_over, striker_id, non_striker_id, bowler_id,
        runs_off_bat, extra_type, extra_runs, penalty_awarded_to)
       VALUES (?, 'PENALTY', ?, ?, ?, ?, ?, 0, 'NONE', ?, ?)`,
      [
        inningsId,
        Math.floor(inn.legal_balls / 6),
        inn.legal_balls % 6,
        strikerId,
        nonStrikerId,
        bowlerId,
        penalty,
        awardedTo
      ]
    );
    await conn.query(
      'UPDATE innings SET total_runs = total_runs + ? WHERE id = ?',
      [penalty, inningsId]
    );
    await conn.commit();
    return inn.match_id;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function retireBatter({
  inningsId,
  strikerId,
  nonStrikerId,
  bowlerId,
  batterId,
  type = 'RETIRED_HURT'
}) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!inn) throw new Error('Innings not found');
    if (inn.is_completed) {
      throw Object.assign(new Error('This innings is already completed.'), { status: 400 });
    }
    const evType = type === 'RETIRED_OUT' ? 'RETIRED_OUT' : 'RETIRED_HURT';
    await conn.query(
      `INSERT INTO deliveries
       (innings_id, event_type, over_number, ball_in_over, striker_id, non_striker_id, bowler_id,
        runs_off_bat, extra_type, extra_runs, is_wicket, wicket_type, dismissed_player_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'NONE', 0, ?, ?, ?)`,
      [
        inningsId,
        evType,
        Math.floor(inn.legal_balls / 6),
        inn.legal_balls % 6,
        strikerId,
        nonStrikerId,
        bowlerId,
        evType === 'RETIRED_OUT' ? 1 : 0,
        evType === 'RETIRED_OUT' ? 'Retired Out' : 'Retired Hurt',
        batterId
      ]
    );
    if (evType === 'RETIRED_OUT') {
      await conn.query('UPDATE innings SET wickets = wickets + 1 WHERE id = ?', [inningsId]);
    }
    await conn.commit();
    return inn.match_id;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function returnBatter({ inningsId, strikerId, nonStrikerId, bowlerId, batterId }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!inn) throw new Error('Innings not found');
    if (inn.is_completed) {
      throw Object.assign(new Error('This innings is already completed.'), { status: 400 });
    }
    await conn.query(
      `INSERT INTO deliveries
       (innings_id, event_type, over_number, ball_in_over, striker_id, non_striker_id, bowler_id,
        runs_off_bat, extra_type, extra_runs, dismissed_player_id)
       VALUES (?, 'RETIRED_RETURN', ?, ?, ?, ?, ?, 0, 'NONE', 0, ?)`,
      [
        inningsId,
        Math.floor(inn.legal_balls / 6),
        inn.legal_balls % 6,
        strikerId,
        nonStrikerId,
        bowlerId,
        batterId
      ]
    );
    await conn.commit();
    return inn.match_id;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function getUndoPreview(inningsId) {
  const [[last]] = await pool.query(
    `SELECT d.*, s.full_name AS striker_name, b.full_name AS bowler_name, pd.full_name AS dismissed_name
     FROM deliveries d
     JOIN players s ON s.id = d.striker_id
     JOIN players b ON b.id = d.bowler_id
     LEFT JOIN players pd ON pd.id = d.dismissed_player_id
     WHERE d.innings_id = ?
     ORDER BY d.id DESC LIMIT 1`,
    [inningsId]
  );
  const [[inn]] = await pool.query('SELECT is_completed FROM innings WHERE id = ?', [inningsId]);
  if (!last || !inn) return null;

  const ev = last.event_type || 'DELIVERY';
  const overLabel = `${last.over_number}.${last.ball_in_over}`;
  let summary = '';
  if (ev === 'PENALTY') {
    summary = `Penalty +${last.extra_runs} runs (${last.penalty_awarded_to || 'BATTING'})`;
  } else if (ev === 'RETIRED_HURT') {
    summary = `Retired Hurt — ${last.dismissed_name || last.striker_name}`;
  } else if (ev === 'RETIRED_OUT') {
    summary = `Retired Out — ${last.dismissed_name || last.striker_name}`;
  } else if (ev === 'RETIRED_RETURN') {
    summary = `Return from injury — ${last.dismissed_name || last.striker_name}`;
  } else if (last.is_wicket) {
    summary = `Wicket (${last.wicket_type || 'Out'}) — ${last.dismissed_name || last.striker_name} off ${last.bowler_name}`;
  } else if (last.extra_type && last.extra_type !== 'NONE') {
    summary = `${last.extra_runs} ${last.extra_type.toLowerCase()} by ${last.bowler_name}`;
  } else {
    summary = `${last.runs_off_bat} run(s) by ${last.striker_name} off ${last.bowler_name}`;
  }

  return {
    deliveryId: last.id,
    eventType: ev,
    overLabel,
    summary,
    strikerName: last.striker_name,
    bowlerName: last.bowler_name,
    runsDelta: Number(last.runs_off_bat || 0) + Number(last.extra_runs || 0),
    wicketsDelta: last.is_wicket ? 1 : 0,
    reopensInnings: Boolean(inn.is_completed),
    restoresFreeHit: Boolean(last.is_free_hit)
  };
}

export async function undoLastBall(inningsId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[last]] = await conn.query(
      'SELECT * FROM deliveries WHERE innings_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
      [inningsId]
    );
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!last || !inn) {
      await conn.rollback();
      return inn?.match_id ?? null;
    }

    const ev = last.event_type || 'DELIVERY';
    await conn.query('DELETE FROM deliveries WHERE id = ?', [last.id]);

    if (ev === 'PENALTY') {
      await conn.query(
        'UPDATE innings SET total_runs = GREATEST(0, total_runs - ?), is_completed = FALSE WHERE id = ?',
        [Number(last.extra_runs || 0), inningsId]
      );
    } else if (ev === 'RETIRED_HURT' || ev === 'RETIRED_RETURN') {
      // No numeric stat changes
    } else if (ev === 'RETIRED_OUT') {
      await conn.query(
        'UPDATE innings SET wickets = GREATEST(0, wickets - 1), is_completed = FALSE WHERE id = ?',
        [inningsId]
      );
    } else {
      const isLegal = last.extra_type !== 'WIDE' && last.extra_type !== 'NO_BALL';
      const totalAdded = Number(last.runs_off_bat || 0) + Number(last.extra_runs || 0);
      const ballFaced = last.extra_type === 'WIDE' ? 0 : 1;
      const bowlerRuns = last.extra_type === 'BYE' || last.extra_type === 'LEG_BYE' ? 0 : totalAdded;
      const bowlerWicket = last.is_wicket && isBowlerWicket(last.wicket_type || 'Caught') ? 1 : 0;

      await conn.query(
        `UPDATE innings
         SET total_runs = GREATEST(0, total_runs - ?),
             wickets = GREATEST(0, wickets - ?),
             legal_balls = GREATEST(0, legal_balls - ?),
             is_completed = FALSE
         WHERE id = ?`,
        [totalAdded, last.is_wicket ? 1 : 0, isLegal ? 1 : 0, inningsId]
      );

      await conn.query(
        `UPDATE player_career_stats
         SET runs_scored = GREATEST(0, runs_scored - ?),
             balls_faced = GREATEST(0, balls_faced - ?),
             fours = GREATEST(0, fours - ?),
             sixes = GREATEST(0, sixes - ?)
         WHERE player_id = ?`,
        [
          last.runs_off_bat,
          ballFaced,
          last.runs_off_bat === 4 ? 1 : 0,
          last.runs_off_bat === 6 ? 1 : 0,
          last.striker_id
        ]
      );
      await conn.query(
        `UPDATE player_career_stats
         SET balls_bowled = GREATEST(0, balls_bowled - ?),
             runs_conceded = GREATEST(0, runs_conceded - ?),
             wickets_taken = GREATEST(0, wickets_taken - ?)
         WHERE player_id = ?`,
        [isLegal ? 1 : 0, bowlerRuns, bowlerWicket, last.bowler_id]
      );
    }

    if (inn.innings_number >= 2) {
      await conn.query(
        `UPDATE matches
         SET status = 'LIVE', result_text = NULL, pom_player_id = NULL, pom_points = NULL, pom_summary = NULL
         WHERE id = ?`,
        [inn.match_id]
      );
    }

    await conn.commit();
    return inn.match_id;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deleteMatch(matchId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'DELETE d FROM deliveries d JOIN innings i ON i.id = d.innings_id WHERE i.match_id = ?',
      [matchId]
    );
    await conn.query('DELETE FROM innings WHERE match_id = ?', [matchId]);
    const [result] = await conn.query('DELETE FROM matches WHERE id = ?', [matchId]);
    await conn.commit();
    return result.affectedRows > 0;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}