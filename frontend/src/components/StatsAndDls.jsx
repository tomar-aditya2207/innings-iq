import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function StatsAndDls() {
  const [stats, setStats] = useState([]);
  const [statsLoading, setStatsLoading] = useState(true);
  const [team1Score, setTeam1Score] = useState(165);
  const [maxOvers, setMaxOvers] = useState(20);
  const [revisedOvers, setRevisedOvers] = useState(12);
  const [wicketsLost, setWicketsLost] = useState(2);
  const [dlsResult, setDlsResult] = useState(null);
  const [calculating, setCalculating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    apiRequest('/api/stats')
      .then((data) => {
        if (active) setStats(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setStats([]);
      })
      .finally(() => {
        if (active) setStatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDls(e) {
    e.preventDefault();
    setError('');
    setCalculating(true);
    try {
      const res = await apiRequest('/api/dls', {
        method: 'POST',
        body: JSON.stringify({
          team1Score: Number(team1Score),
          maxOvers: Number(maxOvers),
          revisedOvers: Number(revisedOvers),
          wicketsLost: Number(wicketsLost)
        })
      });
      setDlsResult(res);
    } catch (err) {
      setError(err.message || 'Could not calculate DLS target.');
    } finally {
      setCalculating(false);
    }
  }

  return (
    <div className="grid-2">
      <div className="card">
        <h3>Career Stats</h3>
        {statsLoading ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading career stats...
          </p>
        ) : stats.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No career stats recorded yet.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th style={{ textAlign: 'right' }}>Runs</th>
                <th style={{ textAlign: 'right' }}>Balls</th>
                <th style={{ textAlign: 'right' }}>Wkts</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((row) => (
                <tr key={row.id}>
                  <td style={{ fontWeight: 600 }}>
                    {row.full_name}{' '}
                    <span className="muted" style={{ fontWeight: 500 }}>
                      ({row.team_short})
                    </span>
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{row.runs_scored}</td>
                  <td style={{ textAlign: 'right' }}>{row.balls_faced}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{row.wickets_taken}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <form className="card" onSubmit={handleDls}>
        <h3>DLS Target Calculator</h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: 10,
            marginBottom: 12
          }}
        >
          <label>
            Team 1 Score
            <input
              type="number"
              min={0}
              value={team1Score}
              onChange={(e) => setTeam1Score(e.target.value)}
            />
          </label>
          <label>
            Max Overs
            <input
              type="number"
              min={1}
              max={50}
              value={maxOvers}
              onChange={(e) => setMaxOvers(e.target.value)}
            />
          </label>
          <label>
            Revised Overs
            <input
              type="number"
              min={1}
              max={50}
              value={revisedOvers}
              onChange={(e) => setRevisedOvers(e.target.value)}
            />
          </label>
          <label>
            Wickets Lost
            <input
              type="number"
              min={0}
              max={10}
              value={wicketsLost}
              onChange={(e) => setWicketsLost(e.target.value)}
            />
          </label>
        </div>

        <button className="primary" type="submit" disabled={calculating}>
          {calculating ? 'Calculating...' : 'Calculate Target'}
        </button>

        {error && (
          <p style={{ color: 'var(--danger)', margin: '12px 0 0', fontWeight: 600 }}>
            {error}
          </p>
        )}

        {dlsResult && (
          <div
            style={{
              marginTop: 14,
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--primary-soft)',
              border: '1px solid var(--primary-border)'
            }}
          >
            <strong style={{ color: 'var(--primary)' }}>
              Revised Target: {dlsResult.revisedTarget}
            </strong>
            <div className="muted" style={{ marginTop: 2 }}>
              Par Score: {dlsResult.parScore} • Resources: {dlsResult.team2Resources}%
            </div>
          </div>
        )}
      </form>
    </div>
  );
}