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

export function computeActiveCrease(last, totalLegalBalls) {
  if (!last) return null;

  let striker = last.striker_id;
  let nonStriker = last.non_striker_id;

  const swapEnds = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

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
    // MCC Law 18.11: Caught, Bowled, LBW, Stumped, etc.
    // Not-out batter returns to original end; incoming takes striker's end (before end-of-over swap).
    const surviving = Number(last.striker_id) === dismissedId ? last.non_striker_id : last.striker_id;
    striker = null;
    nonStriker = surviving;
  } else {
    // Normal delivery or Run Out (physical crossings matter)
    if (crossingRuns % 2 === 1) {
      swapEnds();
    }
    if (isWicket) {
      if (Number(striker) === dismissedId) {
        striker = null;
      } else if (Number(nonStriker) === dismissedId) {
        nonStriker = null;
      }
    }
  }

  const overCompleted = isLegal && Number(totalLegalBalls) > 0 && Number(totalLegalBalls) % 6 === 0;
  if (overCompleted) {
    swapEnds();
  }

  return {
    strikerId: striker,
    nonStrikerId: nonStriker,
    bowlerId: last.bowler_id,
    overCompleted
  };
}

export function computeFreeHitPending(deliveriesDesc) {
  if (!Array.isArray(deliveriesDesc) || deliveriesDesc.length === 0) return false;
  for (const d of deliveriesDesc) {
    const ext = d.extra_type || 'NONE';
    if (ext === 'NO_BALL') return true;
    if (ext === 'WIDE') continue;
    return false;
  }
  return false;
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

export async function createCustomMatch({ title, groundId, oversLimit, teamA, teamB }) {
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
      [finalTitle, groundId ? Number(groundId) : null, teamAId, teamBId, overs, creatorTokenHash]
    );

    await conn.commit();
    return {
      id: matchRes.insertId,
      creatorToken,
      teamAId,
      teamBId
    };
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

  if (currentInnings) {
    const [rows] = await pool.query(
      `SELECT d.*, s.full_name AS striker_name, ns.full_name AS non_striker_name, b.full_name AS bowler_name
       FROM deliveries d
       JOIN players s ON s.id = d.striker_id
       JOIN players ns ON ns.id = d.non_striker_id
       JOIN players b ON b.id = d.bowler_id
       WHERE d.innings_id = ?
       ORDER BY d.id DESC
       LIMIT 18`,
      [currentInnings.id]
    );
    recentDeliveries = rows;
    activeCrease = computeActiveCrease(rows[0], currentInnings.legal_balls);

    const [[batTeamCountRow]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM players WHERE team_id = ?',
      [currentInnings.batting_team_id]
    );
    const battingTeamSize = Number(batTeamCountRow?.cnt || 11);
    const maxWickets = Math.max(1, battingTeamSize - 1);

    const [dismissedRows] = await pool.query(
      `SELECT DISTINCT dismissed_player_id AS player_id
       FROM deliveries
       WHERE innings_id = ? AND is_wicket = 1 AND dismissed_player_id IS NOT NULL`,
      [currentInnings.id]
    );
    const dismissedPlayerIds = dismissedRows.map((r) => Number(r.player_id));

    const [bowlerRows] = await pool.query(
      `SELECT bowler_id,
              SUM(CASE WHEN extra_type NOT IN ('WIDE', 'NO_BALL') THEN 1 ELSE 0 END) AS legal_balls
       FROM deliveries
       WHERE innings_id = ?
       GROUP BY bowler_id`,
      [currentInnings.id]
    );
    const bowlerLegalBalls = {};
    for (const row of bowlerRows) {
      bowlerLegalBalls[Number(row.bowler_id)] = Number(row.legal_balls || 0);
    }

    const lastDelivery = rows[0] || null;
    const isFreeHit = !currentInnings.is_completed && computeFreeHitPending(rows);
    const lastOverBowlerId =
      activeCrease?.overCompleted && lastDelivery ? Number(lastDelivery.bowler_id) : null;

    inningsMeta = {
      battingTeamSize,
      maxWickets,
      maxOversPerBowler: getMaxOversPerBowler(rawMatch.overs_limit),
      dismissedPlayerIds,
      bowlerLegalBalls,
      lastOverBowlerId,
      isCompleted: Boolean(currentInnings.is_completed),
      needsNextBatter:
        !currentInnings.is_completed &&
        Boolean(lastDelivery?.is_wicket) &&
        currentInnings.wickets < maxWickets,
      needsNextBowler: !currentInnings.is_completed && Boolean(activeCrease?.overCompleted),
      isFreeHit
    };
  }

  // Build full Cricbuzz-style scorecard per innings from deliveries
  const scorecards = [];
  for (const inn of innings) {
    const [allDeliveries] = await pool.query(
      `SELECT d.*,
              s.full_name AS striker_name,
              ns.full_name AS non_striker_name,
              b.full_name AS bowler_name,
              pd.full_name AS dismissed_name
       FROM deliveries d
       JOIN players s ON s.id = d.striker_id
       JOIN players ns ON ns.id = d.non_striker_id
       JOIN players b ON b.id = d.bowler_id
       LEFT JOIN players pd ON pd.id = d.dismissed_player_id
       WHERE d.innings_id = ?
       ORDER BY d.id ASC`,
      [inn.id]
    );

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
          isOut: false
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
          runs: 0,
          wickets: 0
        });
      }
      return bowlerMap.get(key);
    };

    const extras = { b: 0, lb: 0, w: 0, nb: 0, total: 0 };
    const nonBowlerOuts = ['Run Out', 'Obstructing the Field', 'Hit the Ball Twice'];

    for (const d of allDeliveries) {
      const extraType = d.extra_type || 'NONE';
      const runsOffBat = Number(d.runs_off_bat || 0);
      const extraRuns = Number(d.extra_runs || 0);
      const isLegal = extraType !== 'WIDE' && extraType !== 'NO_BALL';

      const batter = ensureBatter(d.striker_id, d.striker_name);
      ensureBatter(d.non_striker_id, d.non_striker_name);

      if (extraType !== 'WIDE') {
        batter.balls += 1;
      }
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

      if (d.is_wicket) {
        const outId = Number(d.dismissed_player_id || d.striker_id);
        const outName = d.dismissed_name || d.striker_name;
        const outBatter = ensureBatter(outId, outName);
        outBatter.isOut = true;
        const wType = d.wicket_type || 'Caught';
        if (wType === 'Bowled') {
          outBatter.status = `b ${d.bowler_name}`;
        } else if (wType === 'LBW') {
          outBatter.status = `lbw b ${d.bowler_name}`;
        } else if (wType === 'Caught') {
          outBatter.status = `c & b ${d.bowler_name}`;
        } else if (wType === 'Stumped') {
          outBatter.status = `st b ${d.bowler_name}`;
        } else if (wType === 'Run Out') {
          outBatter.status = 'run out';
        } else if (wType === 'Obstructing the Field') {
          outBatter.status = 'obstructing the field';
        } else if (wType === 'Hit the Ball Twice') {
          outBatter.status = 'hit the ball twice';
        } else {
          outBatter.status = `${wType.toLowerCase()} (${d.bowler_name})`;
        }

        if (!nonBowlerOuts.includes(wType)) {
          bowler.wickets += 1;
        }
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
      battingTeamName: inn.batting_team_name,
      battingShort: inn.batting_short,
      totalRuns: inn.total_runs,
      wickets: inn.wickets,
      overs: formatOvers(inn.legal_balls),
      runRate: inn.legal_balls > 0 ? ((inn.total_runs * 6) / inn.legal_balls).toFixed(2) : '0.00',
      batting,
      extras,
      yetToBat,
      bowling
    });
  }

  return {
    match,
    innings: innings.map((inn) => ({ ...inn, overs: formatOvers(inn.legal_balls) })),
    currentInnings: currentInnings
      ? { ...currentInnings, overs: formatOvers(currentInnings.legal_balls) }
      : null,
    recentDeliveries,
    activeCrease,
    inningsMeta,
    scorecards
  };
}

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
  dismissedPlayerId = null
}) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!inn) throw new Error('Innings not found');
    if (inn.is_completed) {
      throw Object.assign(new Error('This innings is already completed.'), { status: 400 });
    }

    const [[matchRow]] = await conn.query('SELECT overs_limit FROM matches WHERE id = ?', [
      inn.match_id
    ]);
    const [[batCountRow]] = await conn.query(
      'SELECT COUNT(*) AS cnt FROM players WHERE team_id = ?',
      [inn.batting_team_id]
    );
    const maxWickets = Math.max(1, Number(batCountRow?.cnt || 11) - 1);
    const maxOversPerBowler = getMaxOversPerBowler(matchRow?.overs_limit || 10);

    // Block dismissed batters from batting again in the same innings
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

    // Block bowler who has reached max over quota
    const [[bowlerBallsRow]] = await conn.query(
      `SELECT SUM(CASE WHEN extra_type NOT IN ('WIDE', 'NO_BALL') THEN 1 ELSE 0 END) AS legal_balls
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

    // Block consecutive overs by the same bowler
    const [[lastDel]] = await conn.query(
      'SELECT bowler_id, extra_type FROM deliveries WHERE innings_id = ? ORDER BY id DESC LIMIT 1',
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

    // Enforce ICC Free Hit dismissal rules
    const [recentForFh] = await conn.query(
      'SELECT extra_type FROM deliveries WHERE innings_id = ? ORDER BY id DESC LIMIT 20',
      [inningsId]
    );
    const isFreeHitBall = computeFreeHitPending(recentForFh);
    const nonBowlerOuts = ['Run Out', 'Obstructing the Field', 'Hit the Ball Twice'];
    if (isFreeHitBall && isWicket) {
      const chosenType = wicketType || 'Caught';
      if (!nonBowlerOuts.includes(chosenType)) {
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
       (innings_id, over_number, ball_in_over, striker_id, non_striker_id, bowler_id,
        runs_off_bat, extra_type, extra_runs, is_wicket, wicket_type, dismissed_player_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        isWicket ? dismissedPlayerId || strikerId : null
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
    const bowlerWicket = isWicket && !nonBowlerOuts.includes(wicketType) ? 1 : 0;
    await conn.query(
      `UPDATE player_career_stats
       SET balls_bowled = balls_bowled + ?,
           runs_conceded = runs_conceded + ?,
           wickets_taken = wickets_taken + ?
       WHERE player_id = ?`,
      [isLegal ? 1 : 0, bowlerRuns, bowlerWicket, bowlerId]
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

export async function undoLastBall(inningsId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[last]] = await pool.query(
      'SELECT * FROM deliveries WHERE innings_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
      [inningsId]
    );
    const [[inn]] = await conn.query('SELECT * FROM innings WHERE id = ? FOR UPDATE', [inningsId]);
    if (!last || !inn) {
      await conn.rollback();
      return inn?.match_id ?? null;
    }

    const isLegal = last.extra_type !== 'WIDE' && last.extra_type !== 'NO_BALL';
    const totalAdded = last.runs_off_bat + last.extra_runs;
    const ballFaced = last.extra_type === 'WIDE' ? 0 : 1;
    const bowlerRuns = last.extra_type === 'BYE' || last.extra_type === 'LEG_BYE' ? 0 : totalAdded;
    const nonBowlerOuts = ['Run Out', 'Obstructing the Field', 'Hit the Ball Twice'];
    const bowlerWicket = last.is_wicket && !nonBowlerOuts.includes(last.wicket_type) ? 1 : 0;

    await conn.query('DELETE FROM deliveries WHERE id = ?', [last.id]);
    await conn.query(
      `UPDATE innings
       SET total_runs = GREATEST(0, total_runs - ?),
           wickets = GREATEST(0, wickets - ?),
           legal_balls = GREATEST(0, legal_balls - ?),
           is_completed = FALSE
       WHERE id = ?`,
      [totalAdded, last.is_wicket ? 1 : 0, isLegal ? 1 : 0, inningsId]
    );

    if (inn.innings_number >= 2) {
      await conn.query("UPDATE matches SET status = 'LIVE' WHERE id = ?", [inn.match_id]);
    }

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