import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);

const allowedOrigin = (process.env.CORS_ORIGIN || '*').replace(/\/+$/, '');
app.use(
  cors({
    origin: allowedOrigin === '*' ? true : allowedOrigin,
    credentials: true,
  })
);
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl:
    process.env.DB_SSL === 'false'
      ? undefined
      : { minVersion: 'TLSv1.2', rejectUnauthorized: true },
  waitForConnections: true,
  connectionLimit: 10,
});

function resolveNextBatters({
  strikerId,
  nonStrikerId,
  runsCompleted = 0,
  isBoundary = false,
  isLegalDelivery = true,
  legalBallsInOverBefore = 0,
  dismissal = null,
}) {
  let striker = strikerId;
  let nonStriker = nonStrikerId;

  const swapEnds = () => {
    [striker, nonStriker] = [nonStriker, striker];
  };

  if (!isBoundary && runsCompleted % 2 === 1) {
    swapEnds();
  }

  if (dismissal && dismissal.incomingBatterId) {
    if (dismissal.type === 'caught') {
      const surviving =
        String(strikerId) === String(dismissal.outBatterId) ? nonStrikerId : strikerId;
      striker = dismissal.incomingBatterId;
      nonStriker = surviving;
    } else if (String(dismissal.outBatterId) === String(striker)) {
      striker = dismissal.incomingBatterId;
    } else if (String(dismissal.outBatterId) === String(nonStriker)) {
      nonStriker = dismissal.incomingBatterId;
    }
  }

  const overCompleted = isLegalDelivery && legalBallsInOverBefore + 1 === 6;
  if (overCompleted) {
    swapEnds();
  }

  return { strikerId: striker, nonStrikerId: nonStriker, overCompleted };
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ ok: true, status: 'Innings IQ API & DB Online' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/bootstrap', async (_req, res) => {
  try {
    const [teams] = await pool.query('SELECT * FROM teams ORDER BY id ASC');
    const [players] = await pool.query('SELECT * FROM players ORDER BY id ASC');
    const [matches] = await pool.query('SELECT * FROM matches ORDER BY id DESC');
    return res.json({ teams, players, matches });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/matches', async (_req, res) => {
  try {
    const [matches] = await pool.query('SELECT * FROM matches ORDER BY id DESC');
    return res.json(matches);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches', async (req, res) => {
  const { title, teamAId, teamBId, overs = 20 } = req.body;
  try {
    const [result] = await pool.execute(
      'INSERT INTO matches (title, team_a_id, team_b_id, overs) VALUES (?, ?, ?, ?)',
      [title, teamAId, teamBId, Number(overs)]
    );
    const [rows] = await pool.execute('SELECT * FROM matches WHERE id = ?', [result.insertId]);
    return res.status(201).json(rows[0]);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches/:matchId/balls', async (req, res) => {
  const { matchId } = req.params;
  const {
    strikerId = null,
    nonStrikerId = null,
    bowlerId = null,
    runs = 0,
    isBoundary = false,
    extraType = null,
    isLegalDelivery = extraType !== 'wide' && extraType !== 'no_ball',
    isWicket = false,
    dismissalType = null,
    incomingBatterId = null,
  } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [countRows] = await conn.execute(
      'SELECT COUNT(*) AS legalCount FROM balls WHERE match_id = ? AND is_legal = 1',
      [matchId]
    );
    const legalBallsInOverBefore = Number(countRows[0]?.legalCount || 0) % 6;

    const next = resolveNextBatters({
      strikerId,
      nonStrikerId,
      runsCompleted: Number(runs),
      isBoundary: Boolean(isBoundary),
      isLegalDelivery: Boolean(isLegalDelivery),
      legalBallsInOverBefore,
      dismissal: isWicket
        ? {
            type: dismissalType,
            outBatterId: strikerId,
            incomingBatterId,
          }
        : null,
    });

    await conn.execute(
      `INSERT INTO balls
        (match_id, striker_id, non_striker_id, bowler_id, runs, extra_type, is_legal, is_wicket, dismissal_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        matchId,
        strikerId,
        nonStrikerId,
        bowlerId,
        Number(runs),
        extraType,
        isLegalDelivery ? 1 : 0,
        isWicket ? 1 : 0,
        isWicket ? dismissalType : null,
      ]
    );

    const [balls] = await conn.execute('SELECT * FROM balls WHERE match_id = ? ORDER BY id ASC', [
      matchId,
    ]);
    const [matchRows] = await conn.execute('SELECT * FROM matches WHERE id = ?', [matchId]);
    await conn.commit();

    const totalLegalBalls = balls.filter((b) => Boolean(b.is_legal)).length;
    return res.json({
      match: matchRows[0] || { id: Number(matchId) },
      strikerId: next.strikerId,
      nonStrikerId: next.nonStrikerId,
      bowlerId,
      legalBallsInOver: totalLegalBalls % 6,
      overCompleted: next.overCompleted,
      balls,
    });
  } catch (err) {
    await conn.rollback();
    return res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.delete('/api/matches/:matchId', async (req, res) => {
  const { matchId } = req.params;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('DELETE FROM balls WHERE match_id = ?', [matchId]);
    await conn.execute('DELETE FROM innings WHERE match_id = ?', [matchId]);
    const [result] = await conn.execute('DELETE FROM matches WHERE id = ?', [matchId]);
    await conn.commit();

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }
    return res.json({ ok: true, deletedMatchId: matchId });
  } catch (err) {
    await conn.rollback();
    return res.status(500).json({ error: 'Failed to terminate match' });
  } finally {
    conn.release();
  }
});

app.listen(PORT, () => {
  console.log(`Innings IQ backend running on port ${PORT}`);
});