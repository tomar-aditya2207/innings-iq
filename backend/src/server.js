import http from 'http';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { WebSocketServer } from 'ws';
import { pool } from './db.js';
import { calculateDlsTarget } from './dls.js';
import { getMatchState, startInnings, recordBall, undoLastBall, deleteMatch } from './scoringService.js';

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function broadcastPayload(payload) {
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(serialized);
  }
}

async function broadcastMatch(matchId) {
  const state = await getMatchState(matchId);
  if (!state) return;
  broadcastPayload({ type: 'MATCH_UPDATE', matchId: Number(matchId), data: state });
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, status: 'Innings IQ API & DB Online' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/bootstrap', async (_req, res) => {
  const [matches] = await pool.query(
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
  res.json({ matches, teams, grounds, players });
});

app.post('/api/matches', async (req, res) => {
  const { title, groundId, teamAId, teamBId, oversLimit = 20 } = req.body;
  const [result] = await pool.query(
    `INSERT INTO matches (title, ground_id, team_a_id, team_b_id, overs_limit)
     VALUES (?, ?, ?, ?, ?)`,
    [title, groundId || null, teamAId, teamBId, Number(oversLimit) || 20]
  );
  res.status(201).json({ id: result.insertId });
});

app.get('/api/matches/:id', async (req, res) => {
  const state = await getMatchState(req.params.id);
  if (!state) return res.status(404).json({ error: 'Match not found' });
  res.json(state);
});

app.delete('/api/matches/:id', async (req, res) => {
  try {
    const matchId = Number(req.params.id);
    const deleted = await deleteMatch(matchId);
    if (!deleted) return res.status(404).json({ error: 'Match not found' });
    broadcastPayload({ type: 'MATCH_DELETED', matchId });
    res.json({ ok: true, deletedMatchId: matchId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches/:id/innings', async (req, res) => {
  const inningsId = await startInnings({
    matchId: Number(req.params.id),
    battingTeamId: Number(req.body.battingTeamId),
    bowlingTeamId: Number(req.body.bowlingTeamId)
  });
  await broadcastMatch(req.params.id);
  res.status(201).json({ inningsId });
});

app.post('/api/innings/:id/balls', async (req, res) => {
  const matchId = await recordBall({ inningsId: Number(req.params.id), ...req.body });
  await broadcastMatch(matchId);
  res.status(201).json(await getMatchState(matchId));
});

app.post('/api/innings/:id/undo', async (req, res) => {
  const matchId = await undoLastBall(Number(req.params.id));
  if (matchId) await broadcastMatch(matchId);
  res.json(matchId ? await getMatchState(matchId) : { ok: true });
});

app.get('/api/stats', async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT p.id, p.full_name, p.role, t.short_name AS team_short, s.*
     FROM players p
     JOIN teams t ON t.id = p.team_id
     JOIN player_career_stats s ON s.player_id = p.id
     ORDER BY s.runs_scored DESC, s.wickets_taken DESC, p.id ASC`
  );
  res.json(rows);
});

app.post('/api/dls', (req, res) => {
  res.json(calculateDlsTarget(req.body));
});

const port = Number(process.env.PORT || 5000);
server.listen(port, () => {
  console.log(`Innings IQ server running on port ${port}`);
});