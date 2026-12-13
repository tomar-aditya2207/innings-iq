function formatBall(d) {
  if (d.is_wicket) return 'W';
  if (d.extra_type === 'WIDE') return `${d.extra_runs}Wd`;
  if (d.extra_type === 'NO_BALL') return `${d.runs_off_bat + d.extra_runs}Nb`;
  if (d.extra_type === 'BYE') return `${d.extra_runs}B`;
  if (d.extra_type === 'LEG_BYE') return `${d.extra_runs}Lb`;
  return String(d.runs_off_bat);
}

export default function ViewerBoard({ matchState }) {
  if (!matchState) {
    return <div className="card">Select a match from Schedule &amp; Teams to watch live.</div>;
  }

  const { match, currentInnings, recentDeliveries } = matchState;

  return (
    <div className="card">
      <div className="muted">
        {match.title} • {match.ground_name || 'Ground TBD'}
      </div>
      {!currentInnings ? (
        <p style={{ marginTop: 12 }}>Waiting for scorer to start Innings 1...</p>
      ) : (
        <>
          <div className="score-big">
            {currentInnings.batting_short} {currentInnings.total_runs}/{currentInnings.wickets}
            <span className="muted" style={{ fontSize: '1.1rem', marginLeft: 10 }}>
              ({currentInnings.overs} / {match.overs_limit} ov)
            </span>
          </div>
          {currentInnings.target_runs && (
            <div className="muted">Target: {currentInnings.target_runs}</div>
          )}

          <div className="pills">
            {[...recentDeliveries].reverse().map((d) => (
              <span
                key={d.id}
                className={`pill ${
                  d.is_wicket
                    ? 'wicket'
                    : d.runs_off_bat === 4 || d.runs_off_bat === 6
                      ? 'boundary'
                      : ''
                }`}
              >
                {formatBall(d)}
              </span>
            ))}
          </div>

          <div style={{ marginTop: 16 }}>
            <strong>Recent Balls</strong>
            {recentDeliveries.slice(0, 8).map((d) => (
              <div key={d.id} className="muted" style={{ marginTop: 6 }}>
                {d.over_number}.{d.ball_in_over} — {d.bowler_name} to {d.striker_name}:{' '}
                <strong>{formatBall(d)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}