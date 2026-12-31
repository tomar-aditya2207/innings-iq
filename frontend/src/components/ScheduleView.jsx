import { useState } from 'react';
import {
  apiRequest,
  getCreatorToken,
  hasCreatorToken,
  isAdminLoggedIn,
  removeCreatorToken,
  saveCreatorToken
} from '../api.js';

function resizeNames(prev, count) {
  const next = prev.slice(0, count);
  while (next.length < count) next.push('');
  return next;
}

async function copyTextSafe(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

export default function ScheduleView({
  bootstrap,
  onRefresh,
  onOpenViewer,
  onOpenScorecard,
  onOpenScorer
}) {
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [teamAName, setTeamAName] = useState('');
  const [teamACount, setTeamACount] = useState(5);
  const [teamAPlayers, setTeamAPlayers] = useState(Array(5).fill(''));

  const [teamBName, setTeamBName] = useState('');
  const [teamBCount, setTeamBCount] = useState(5);
  const [teamBPlayers, setTeamBPlayers] = useState(Array(5).fill(''));

  const [oversLimit, setOversLimit] = useState(10);
  const [title, setTitle] = useState('');
  const [groundId, setGroundId] = useState('');
  const [customGroundName, setCustomGroundName] = useState('');
  const [customGroundCity, setCustomGroundCity] = useState('Bhopal');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const matches = bootstrap?.matches || [];
  const grounds = bootstrap?.grounds || [];
  const isCustomGround = groundId === '__custom__';

  function handleTeamACountChange(val) {
    const n = Math.max(2, Math.min(15, Number(val) || 2));
    setTeamACount(n);
    setTeamAPlayers((prev) => resizeNames(prev, n));
  }

  function handleTeamBCountChange(val) {
    const n = Math.max(2, Math.min(15, Number(val) || 2));
    setTeamBCount(n);
    setTeamBPlayers((prev) => resizeNames(prev, n));
  }

  function updateTeamAPlayer(index, value) {
    setTeamAPlayers((prev) => prev.map((p, i) => (i === index ? value : p)));
  }

  function updateTeamBPlayer(index, value) {
    setTeamBPlayers((prev) => prev.map((p, i) => (i === index ? value : p)));
  }

  async function handleCreateMatch(e) {
    e.preventDefault();
    setError('');
    setNotice('');

    const cleanA = teamAName.trim();
    const cleanB = teamBName.trim();
    const playersA = teamAPlayers.map((p) => p.trim());
    const playersB = teamBPlayers.map((p) => p.trim());
    const cleanGroundName = customGroundName.trim();
    const cleanGroundCity = customGroundCity.trim() || 'Bhopal';
    const overs = Math.max(1, Math.min(50, Number(oversLimit) || 10));

    if (!cleanA || !cleanB) {
      setError('Please enter names for both teams.');
      return;
    }
    if (cleanA.toLowerCase() === cleanB.toLowerCase()) {
      setError('Both teams must have different names.');
      return;
    }
    if (playersA.some((p) => !p)) {
      setError(`Please enter all ${teamACount} player names for ${cleanA}.`);
      return;
    }
    if (playersB.some((p) => !p)) {
      setError(`Please enter all ${teamBCount} player names for ${cleanB}.`);
      return;
    }
    if (isCustomGround && !cleanGroundName) {
      setError('Please enter a stadium / ground name.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: title.trim() || `${cleanA} vs ${cleanB}`,
        groundId: isCustomGround ? null : Number(groundId) || grounds[0]?.id || null,
        customGround: isCustomGround
          ? { name: cleanGroundName, city: cleanGroundCity }
          : null,
        oversLimit: overs,
        teamA: { name: cleanA, playerCount: teamACount, players: playersA },
        teamB: { name: cleanB, playerCount: teamBCount, players: playersB }
      };

      const created = await apiRequest('/api/matches', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      saveCreatorToken(created.id, created.creatorToken);

      setTeamAName('');
      setTeamAPlayers(Array(teamACount).fill(''));
      setTeamBName('');
      setTeamBPlayers(Array(teamBCount).fill(''));
      setTitle('');
      setGroundId('');
      setCustomGroundName('');
      setCustomGroundCity('Bhopal');
      setShowCreateForm(false);
      setNotice(
        'Match created! Only you (this browser or private scorer link) can score or terminate it.'
      );

      await onRefresh();
      onOpenScorer(created.id);
    } catch (err) {
      setError(err.message || 'Could not create match.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyViewerLink(matchId) {
    const url = `${window.location.origin}/?match=${matchId}`;
    try {
      await copyTextSafe(url);
      setNotice('Viewer link copied — friends can watch live score (read-only).');
    } catch {
      setError('Could not copy link automatically.');
    }
  }

  async function handleCopyScorerLink(matchId) {
    const token = getCreatorToken(matchId);
    if (!token) return;
    const url = `${window.location.origin}/?match=${matchId}&scorer=${token}`;
    try {
      await copyTextSafe(url);
      setNotice('Private scorer link copied — only share this if handing off scoring.');
    } catch {
      setError('Could not copy link automatically.');
    }
  }

  async function handleDeleteMatch(m) {
    const token = getCreatorToken(m.id);
    if (!token && !isAdminLoggedIn()) return;
    const confirmed = window.confirm(
      `Terminate "${m.title}" and permanently delete all its innings and ball history?`
    );
    if (!confirmed) return;

    setError('');
    try {
      await apiRequest(`/api/matches/${m.id}`, {
        method: 'DELETE',
        creatorToken: token
      });
      removeCreatorToken(m.id);
      await onRefresh();
      setNotice(`Match "${m.title}" terminated.`);
    } catch (err) {
      setError(err.message || 'Could not terminate match.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Matches</h3>
          <button
            type="button"
            className="primary"
            onClick={() => {
              setError('');
              setShowCreateForm((prev) => !prev);
            }}
          >
            {showCreateForm ? 'Close Form' : '+ Create New Match'}
          </button>
        </div>

        {matches.length === 0 && (
          <p className="muted">
            No matches scheduled yet. Click <strong>+ Create New Match</strong> to start one.
          </p>
        )}

        <div style={{ display: 'grid', gap: 10 }}>
          {matches.map((m) => {
            const hasToken = hasCreatorToken(m.id);
            const isCreator = hasToken || isAdminLoggedIn();
            return (
              <div
                key={m.id}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  padding: 12,
                  border: '1px solid var(--border)',
                  borderRadius: 10
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {m.title}{' '}
                    <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
                      — {isCreator ? 'You are Scorer' : 'Viewer (Read-Only)'}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {m.team_a_name} vs {m.team_b_name} • {m.overs_limit} overs
                    {m.ground_name
                      ? ` • ${m.ground_name}${m.ground_city ? ` (${m.ground_city})` : ''}`
                      : ''}{' '}
                    ({m.status})
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => onOpenViewer(m.id)}>
                    Watch Live Score
                  </button>
                  <button
                    type="button"
                    onClick={() => (onOpenScorecard || onOpenViewer)(m.id)}
                  >
                    Scorecard
                  </button>
                  <button type="button" onClick={() => handleCopyViewerLink(m.id)}>
                    Copy Viewer Link
                  </button>
                  {isCreator && (
                    <>
                      <button type="button" className="primary" onClick={() => onOpenScorer(m.id)}>
                        Score Match
                      </button>
                      {hasToken && (
                        <button type="button" onClick={() => handleCopyScorerLink(m.id)}>
                          Copy Scorer Link
                        </button>
                      )}
                      <button type="button" className="danger" onClick={() => handleDeleteMatch(m)}>
                        Terminate
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {notice && !showCreateForm && (
          <p style={{ color: 'var(--primary)', margin: '12px 0 0', fontWeight: 600 }}>
            {notice}
          </p>
        )}
        {error && !showCreateForm && (
          <p style={{ color: 'var(--danger)', margin: '12px 0 0', fontWeight: 600 }}>
            {error}
          </p>
        )}
      </div>

      {showCreateForm && (
        <form className="card" onSubmit={handleCreateMatch}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>Create New Match</h3>
            <button type="button" onClick={() => setShowCreateForm(false)}>
              Cancel
            </button>
          </div>

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 10,
              marginBottom: 14
            }}
          >
            <div className="row" style={{ marginBottom: 10 }}>
              <input
                placeholder="Team 1 Name (e.g. CSE Strikers)"
                value={teamAName}
                onChange={(e) => setTeamAName(e.target.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <label className="muted" style={{ fontSize: 13 }}>
                Players:
              </label>
              <select value={teamACount} onChange={(e) => handleTeamACountChange(e.target.value)}>
                {Array.from({ length: 14 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n} players
                  </option>
                ))}
              </select>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: 8
              }}
            >
              {teamAPlayers.map((name, idx) => (
                <input
                  key={`a-${idx}`}
                  placeholder={`${teamAName.trim() || 'Team 1'} — Player ${idx + 1}`}
                  value={name}
                  onChange={(e) => updateTeamAPlayer(idx, e.target.value)}
                />
              ))}
            </div>
          </div>

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 10,
              marginBottom: 14
            }}
          >
            <div className="row" style={{ marginBottom: 10 }}>
              <input
                placeholder="Team 2 Name (e.g. ECE Titans)"
                value={teamBName}
                onChange={(e) => setTeamBName(e.target.value)}
                style={{ flex: 1, minWidth: 200 }}
              />
              <label className="muted" style={{ fontSize: 13 }}>
                Players:
              </label>
              <select value={teamBCount} onChange={(e) => handleTeamBCountChange(e.target.value)}>
                {Array.from({ length: 14 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n} players
                  </option>
                ))}
              </select>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: 8
              }}
            >
              {teamBPlayers.map((name, idx) => (
                <input
                  key={`b-${idx}`}
                  placeholder={`${teamBName.trim() || 'Team 2'} — Player ${idx + 1}`}
                  value={name}
                  onChange={(e) => updateTeamBPlayer(idx, e.target.value)}
                />
              ))}
            </div>
          </div>

          <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            <label className="muted" style={{ fontSize: 13 }}>
              Overs to be played:
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={oversLimit}
              onChange={(e) => setOversLimit(e.target.value)}
              style={{ width: 85 }}
            />
            <input
              placeholder="Match title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{ flex: 1, minWidth: 180 }}
            />
            <select value={groundId} onChange={(e) => setGroundId(e.target.value)}>
              <option value="">Default ground</option>
              {grounds.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.city})
                </option>
              ))}
              <option value="__custom__">+ Custom stadium...</option>
            </select>
          </div>

          {isCustomGround && (
            <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
              <input
                placeholder="Stadium / Ground name (e.g. LNCT Main Ground)"
                value={customGroundName}
                onChange={(e) => setCustomGroundName(e.target.value)}
                style={{ flex: 2, minWidth: 220 }}
              />
              <input
                placeholder="City (e.g. Bhopal)"
                value={customGroundCity}
                onChange={(e) => setCustomGroundCity(e.target.value)}
                style={{ flex: 1, minWidth: 140 }}
              />
            </div>
          )}

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Match'}
            </button>
          </div>

          {error && <p style={{ color: 'var(--danger)', margin: '10px 0 0' }}>{error}</p>}
          {notice && <p style={{ color: 'var(--primary)', margin: '10px 0 0' }}>{notice}</p>}
        </form>
      )}
    </div>
  );
}