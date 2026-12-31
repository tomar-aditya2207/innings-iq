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
  recordPenaltyRuns,
  retireBatter,
  returnBatter,
  getUndoPreview,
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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parsePositiveId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Gate every /api/* route except health, site login, and public WhatsApp OG share previews
app.use('/api', (req, res, next) => {
  if (
    req.path === '/auth/site-login' ||
    req.path === '/health' ||
    req.path.startsWith('/share/')
  ) {
    return next();
  }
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

// Public Open Graph HTML endpoint for rich WhatsApp link previews
app.get('/api/share/:id', async (req, res) => {
  try {
    const matchId = parsePositiveId(req.params.id);
    if (!matchId) return res.status(400).send('Invalid match ID.');

    const state = await getMatchState(matchId);
    if (!state) return res.status(404).send('Match not found.');

    const { match, innings, playerOfTheMatch } = state;
    const title = `${match.team_a_name} vs ${match.team_b_name} — Innings IQ`;
    const scoreLines = innings
      .map((i) => `${i.batting_short}: ${i.total_runs}/${i.wickets} (${i.overs} ov)`)
      .join(' | ');
    const descParts = [scoreLines];
    if (match.result_text) descParts.push(match.result_text);
    else if (match.status === 'LIVE') descParts.push('LIVE Match');
    if (playerOfTheMatch?.name) descParts.push(`PoM: ${playerOfTheMatch.name}`);

    const description =
      descParts.filter(Boolean).join(' • ') || 'Live cricket scoring & scorecard';
    const targetUrl = `/?match=${matchId}`;
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const shareUrl = host ? `${proto}://${host}/api/share/${matchId}` : targetUrl;
    const imageUrl = host
      ? `${proto}://${host}/logo-inningsiq-sm.png`
      : '/logo-inningsiq-sm.png';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta property="og:image" content="${escapeHtml(imageUrl)}" />
  <meta http-equiv="refresh" content="0;url=${escapeHtml(targetUrl)}" />
</head>
<body>
  <p>Opening match scorecard... <a href="${escapeHtml(targetUrl)}">Click here</a></p>
</body>
</html>`);
  } catch (_err) {
    res.status(500).send('Unable to load match preview.');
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
    const matchId = parsePositiveId(req.params.id);
    if (!matchId) return res.status(400).json({ error: 'Invalid match ID.' });
    const state = await getMatchState(matchId);
    if (!state) return res.status(404).json({ error: 'Match not found.' });
    res.json(state);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/matches/:id/complete', async (req, res) => {
  try {
    const matchId = parsePositiveId(req.params.id);
    if (!matchId) return res.status(400).json({ error: 'Invalid match ID.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;

    const resultText = String(req.body?.resultText || 'Match completed').trim();
    await pool.query('UPDATE innings SET is_completed = TRUE WHERE match_id = ?', [matchId]);
    await pool.query("UPDATE matches SET status = 'COMPLETED', result_text = ? WHERE id = ?", [
      resultText,
      matchId
    ]);
    res.json(await getMatchState(matchId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/matches/:id', async (req, res) => {
  try {
    const matchId = parsePositiveId(req.params.id);
    if (!matchId) return res.status(400).json({ error: 'Invalid match ID.' });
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
    const matchId = parsePositiveId(req.params.id);
    if (!matchId) return res.status(400).json({ error: 'Invalid match ID.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    const inningsId = await startInnings({
      matchId,
      battingTeamId: Number(req.body.battingTeamId),
      bowlingTeamId: Number(req.body.bowlingTeamId)
    });
    res.status(201).json({ inningsId });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/balls', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await recordBall({ inningsId, ...req.body });
    res.status(201).json(await getMatchState(matchId));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/penalty', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await recordPenaltyRuns({ inningsId, ...req.body });
    res.status(201).json(await getMatchState(matchId));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/retire', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await retireBatter({ inningsId, ...req.body });
    res.status(201).json(await getMatchState(matchId));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/return-batter', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    await returnBatter({ inningsId, ...req.body });
    res.status(201).json(await getMatchState(matchId));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/api/innings/:id/undo-preview', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
    const matchId = await getInningsMatchId(inningsId);
    if (!matchId) return res.status(404).json({ error: 'Innings not found.' });
    const allowed = await requireMatchCreator(matchId, req, res);
    if (!allowed) return;
    const preview = await getUndoPreview(inningsId);
    if (!preview) return res.status(404).json({ error: 'No deliveries to undo.' });
    res.json(preview);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/innings/:id/undo', async (req, res) => {
  try {
    const inningsId = parsePositiveId(req.params.id);
    if (!inningsId) return res.status(400).json({ error: 'Invalid innings ID.' });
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