import { useState } from 'react';
import { apiRequest } from '../api.js';

export default function ScheduleView({ bootstrap, onRefresh, onOpenViewer, onOpenScorer }) {
  const { matches, teams, grounds } = bootstrap;
  const [title, setTitle] = useState('');
  const [groundId, setGroundId] = useState(grounds[0]?.id || '');
  const [teamAId, setTeamAId] = useState(teams[0]?.id || '');
  const [teamBId, setTeamBId] = useState(teams[1]?.id || '');
  const [oversLimit, setOversLimit] = useState(20);
  const [error, setError] = useState('');

  async function handleCreateMatch(e) {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Enter a match title.');
      return;
    }
    if (String(teamAId) === String(teamBId)) {
      setError('Choose two different teams.');
      return;
    }
    try {
      await apiRequest('/api/matches', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          groundId: Number(groundId) || bootstrap.grounds?.[0]?.id || null,
          teamAId: Number(teamAId) || bootstrap.teams?.[0]?.id,
          teamBId: Number(teamBId) || bootstrap.teams?.[1]?.id || bootstrap.teams?.[0]?.id,
          oversLimit: Number(oversLimit) || 20
        })
      });
      setTitle('');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="card">
        <h3>Matches</h3>
        {matches.map((m) => (
          <div key={m.id} className="card" style={{ marginBottom: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>{m.title}</strong>
                <div className="muted">
                  {m.team_a_name} vs {m.team_b_name} • {m.overs_limit} overs •{' '}
                  {m.ground_name || 'TBD'} ({m.status})
                </div>
              </div>
              <div className="row">
                <button onClick={() => onOpenViewer(m.id)}>Watch Live Score</button>
                <button className="primary" onClick={() => onOpenScorer(m.id)}>
                  Score Match
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <form className="card" onSubmit={handleCreateMatch}>
        <h3>Schedule New Match</h3>
        <div className="row">
          <input
            placeholder="Match title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select value={teamAId} onChange={(e) => setTeamAId(e.target.value)}>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select value={teamBId} onChange={(e) => setTeamBId(e.target.value)}>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <select value={groundId} onChange={(e) => setGroundId(e.target.value)}>
            {grounds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.city})
              </option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            max="50"
            style={{ width: 90 }}
            value={oversLimit}
            onChange={(e) => setOversLimit(e.target.value)}
          />
          <button className="primary" type="submit">
            Create Match
          </button>
        </div>
        {error && <p style={{ color: '#f87171' }}>{error}</p>}
      </form>
    </div>
  );
}