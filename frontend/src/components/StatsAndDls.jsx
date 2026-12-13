import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';

export default function StatsAndDls() {
  const [stats, setStats] = useState([]);
  const [team1Score, setTeam1Score] = useState(165);
  const [maxOvers, setMaxOvers] = useState(20);
  const [revisedOvers, setRevisedOvers] = useState(12);
  const [wicketsLost, setWicketsLost] = useState(2);
  const [dlsResult, setDlsResult] = useState(null);

  useEffect(() => {
    apiRequest('/api/stats').then(setStats).catch(() => {});
  }, []);

  async function handleDls(e) {
    e.preventDefault();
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
  }

  return (
    <div className="grid-2">
      <div className="card">
        <h3>Career Stats</h3>
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Runs</th>
              <th>Balls</th>
              <th>Wkts</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.full_name} ({row.team_short})
                </td>
                <td>{row.runs_scored}</td>
                <td>{row.balls_faced}</td>
                <td>{row.wickets_taken}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="card" onSubmit={handleDls}>
        <h3>DLS Target Calculator</h3>
        <div className="row" style={{ marginBottom: 10 }}>
          <input
            type="number"
            value={team1Score}
            onChange={(e) => setTeam1Score(e.target.value)}
            placeholder="Team 1 Score"
          />
          <input
            type="number"
            value={maxOvers}
            onChange={(e) => setMaxOvers(e.target.value)}
            placeholder="Max Overs"
          />
          <input
            type="number"
            value={revisedOvers}
            onChange={(e) => setRevisedOvers(e.target.value)}
            placeholder="Revised Overs"
          />
          <input
            type="number"
            min="0"
            max="10"
            value={wicketsLost}
            onChange={(e) => setWicketsLost(e.target.value)}
            placeholder="Wickets Lost"
          />
          <button className="primary" type="submit">
            Calculate Target
          </button>
        </div>
        {dlsResult && (
          <div>
            <strong>Revised Target: {dlsResult.revisedTarget}</strong>
            <div className="muted">
              Par Score: {dlsResult.parScore} • Resources: {dlsResult.team2Resources}%
            </div>
          </div>
        )}
      </form>
    </div>
  );
}