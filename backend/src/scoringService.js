import { pool } from './db.js';

export function formatOvers(legalBalls) {
  const balls = Number(legalBalls || 0);
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

export async function getMatchState(matchId) {
  const [[match]] = await pool.query(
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
  if (!match) return null;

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

    const last = rows[0];
    if (last) {
      let striker = last.striker_id;
      let nonStriker = last.non_striker_id;

      const swapEnds = () => {
        [striker, nonStriker] = [nonStriker, striker];
      };

      const isLegal = last.extra_type !== 'WIDE' && last.extra_type !== 'NO_BALL';
      const crossingRuns =
        last.extra_type === 'WIDE' || last.extra_type === 'NO_BALL'
          ? Math.max(0, Number(last.extra_runs || 0) - 1) + Number(last.runs_off_bat || 0)
          : Number(last.runs_off_bat || 0) + Number(last.extra_runs || 0);

      if (crossingRuns % 2 === 1) {
        swapEnds();
      }

      if (last.is_wicket) {
        const outId = Number(last.dismissed_player_id || last.striker_id);
        if (last.wicket_type === 'Caught') {
          const surviving = Number(last.striker_id) === outId ? last.non_striker_id : last.striker_id;
          striker = null;
          nonStriker = surviving;
        } else if (Number(striker) === outId) {
          striker = null;
        } else if (Number(nonStriker) === outId) {
          nonStriker = null;
        }
      }

      if (isLegal && Number(currentInnings.legal_balls) > 0 && Number(currentInnings.legal_balls) % 6 === 0) {
        swapEnds();
      }

      activeCrease = {
        strikerId: striker,
        nonStrikerId: nonStriker,
        bowlerId: last.bowler_id
      };
    }
  }

  return {
    match,
    innings: innings.map((inn) => ({ ...inn, overs: formatOvers(inn.legal_balls) })),
    currentInnings: currentInnings
      ? { ...currentInnings, overs: formatOvers(currentInnings.legal_balls) }
      : null,
    recentDeliveries,
    activeCrease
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
    const bowlerWicket = isWicket && wicketType !== 'Run Out' ? 1 : 0;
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
    const [[last]] = await conn.query(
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
    const bowlerWicket = last.is_wicket && last.wicket_type !== 'Run Out' ? 1 : 0;

    await conn.query('DELETE FROM deliveries WHERE id = ?', [last.id]);
    await conn.query(
      `UPDATE innings
       SET total_runs = GREATEST(0, total_runs - ?),
           wickets = GREATEST(0, wickets - ?),
           legal_balls = GREATEST(0, legal_balls - ?)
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