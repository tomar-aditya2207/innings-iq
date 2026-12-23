import express from 'express';
import cors from 'cors';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../backend/src/db.js';
import { calculateDlsTarget } from '../backend/src/dls.js';
import {
  createCustomMatch,
  getMatchState,
  getMatchCreatorHash,
  getInningsMatchId,
  verifyCreatorToken,
  stripSensitiveMatchFields,
  startInnings,
  recordBall,
  undoLastBall,
  deleteMatch
} from '../backend/src/scoringService.js';

const app = express();
app.use(cors());
app.use(express.json());

function verifySecret(provided, configured) {
  if (!configured || !provided) return false;
  const a = createHash('sha256').update(String(provided), 'utf8').digest();
  const b = createHash('sha256').update(String(configured), 'utf8').digest();
  return a.length === b.length && timingSafeEqual(a, b);
}

// Gate every /api/* route except health and the site login check
app.use('/api', (req, res, next) => {
  if (req.path === '/auth/site-login' || req.path === '/health') return next();
  if (!process.env.SITE_PASSWORD) return next();
  if (verifySecret(req.headers['x-site-password'], process.env.SITE_PASSWORD)) return next();
  res.status(401).json({ error: 'Site password required.' });
});

async function requireMatchCreator(matchId, req, res) {
  const record = await getMatchCreatorHash(matchId);
  if (!record) {
    res.status(404).json({ error: 'Match not found.' });
    return false;
  }
  if (verifySecret(req.headers['x-admin-password'], process.env.ADMIN_PASSWORD)) {
    return true;
  }
  const provided = req.headers['x-creator-token'];
  if (!record.creator_token_hash || !verifyCreatorToken(provided, record.creator_token_hash)) {
    res.status(403).json({
      error: 'Only the match creator or site owner can score, edit, or terminate this match.'
    });
    return false;
  }
  return true;
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, status: 'Innings IQ API & DB Online (Vercel)' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/auth/site-login', (req, res) => {
  const { password } = req.body || {};
  if (!process.env.SITE_PASSWORD) {
    return res.status(500).json({ error: 'SITE_PASSWORD is not configured on the server.' });
  }
  if (!verifySecret(password, process.env.SITE_PASSWORD)) {
    return res.status(401).json({ error: 'Incorrect site password.' });
  }
  res.json({ ok: true });
});

app.post('/api/auth/admin-login', (req, res) => {
  const { password } = req.body || {};
  if (!process.env.ADMIN_PASSWORD) {
    return res.status(500).json({ error: 'ADMIN_PASSWORD is not configured on the server.' });
  }
  if (!verifySecret(password, process.env.ADMIN_PASSWORD)) {
    return res.status(401).json({ error: 'Incorrect admin password.' });
  }
  res.json({ ok: true });
});

app.get('/api/bootstrap', async (_req, res) => {
  try {
    const [rawMatches] = await pool.query(
      `SELECT m.*, g.name AS ground_name, g.city AS ground_city,
              ta.name AS team_a_name, ta.short_name AS team_a_short,
              tb.name AS team_b_name, tb.short_name AS team_b_short
       FROM matches m
       LEFT JOIN grounds g ON g.id = m.ground_id
       JOIN teams ta ON ta.id = m.team_a_id
       JOIN teams tb ON tb.id = m.team_b_id
       ORDER BY m.id DESC`
    );
    const [teams] = await pool.query('SELECT * FROM teams ORDER BY id ASC');
    const [grounds] = await pool.query('SELECT * FROM grounds ORDER BY id ASC');
    const [players] = await pool.query('SELECT * FROM players ORDER BY team_id, id');
    res.json({
      matches: rawMatches.map(stripSensitiveMatchFields),
      teams,
      grounds,
      players
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches', async (req, res) => {
  try {
    const created = await createCustomMatch(req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/api/matches/:id', async (req, res) => {
  try {
    const state = await getMatchState(req.params.id);
    if (!state) return res.status(404).json({ error: 'Match not found.' });
    res.json(state);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/matches/:id', async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await deleteMatch(matchId);
    res.json({ ok: true, deletedMatchId: matchId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches/:id/innings', async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    const inningsId = await startInnings({
      matchId,
      battingTeamId: Number(req.body.battingTeamId),
      bowlingTeamId: Number(req.body.bowlingTeamId)
    });
    res.status(201).json({ inningsId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/balls', async (req, res) => {
  try {
    const inningsId = Number(req.params.id);
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await recordBall({ inningsId, ...req.body });
    res.status(201).json(await getMatchState(matchId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/undo', async (req, res) => {
  try {
    const inningsId = Number(req.params.id);
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await undoLastBall(inningsId);
    res.json(await getMatchState(matchId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/stats', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.id, p.full_name, p.role, t.short_name AS team_short, s.*
       FROM players p
       JOIN teams t ON t.id = p.team_id
       JOIN player_career_stats s ON s.player_id = p.id
       ORDER BY s.runs_scored DESC, s.wickets_taken DESC, p.id ASC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/dls', (req, res) => {
  res.json(calculateDlsTarget(req.body));
});

export default app;