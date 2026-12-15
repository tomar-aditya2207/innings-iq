import { useEffect, useState } from 'react';
import { apiRequest } from './api';
import ScheduleView from './components/ScheduleView';
import ViewerBoard from './components/ViewerBoard';
import ScorerConsole from './components/ScorerConsole';
import StatsAndDls from './components/StatsAndDls';

export default function App() {
  const [tab, setTab] = useState('schedule');
  const [online, setOnline] = useState(false);
  const [bootstrap, setBootstrap] = useState({ teams: [], players: [], matches: [] });
  const [matchState, setMatchState] = useState(null);

  async function loadBootstrap() {
    try {
      const data = await apiRequest('/api/bootstrap');
      setBootstrap({
        teams: data.teams || [],
        players: data.players || [],
        matches: data.matches || [],
      });
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }

  useEffect(() => {
    loadBootstrap();
  }, []);

  function handleStateUpdate(nextState) {
    setMatchState(nextState);
    if (nextState === null) {
      loadBootstrap();
    }
  }

  return (
    <div className="app-shell">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>Innings IQ</h1>
          <p>Live ball-by-ball cricket scoring &amp; career stats</p>
        </div>
        <span className={online ? 'badge-online' : 'badge-reconnecting'}>
          {online ? 'LIVE SYNC ON' : 'RECONNECTING'}
        </span>
      </header>

      <nav className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setTab('schedule')}>
          Schedule &amp; Teams
        </button>
        <button type="button" onClick={() => setTab('viewer')}>
          Live Scoreboard
        </button>
        <button type="button" onClick={() => setTab('scorer')}>
          Scorer Console
        </button>
        <button type="button" onClick={() => setTab('stats')}>
          Career Stats &amp; DLS
        </button>
      </nav>

      {tab === 'schedule' && (
        <ScheduleView
          bootstrap={bootstrap}
          onMatchSelected={(m) => {
            setMatchState(m);
            setTab('scorer');
          }}
          onRefresh={loadBootstrap}
        />
      )}
      {tab === 'viewer' && <ViewerBoard matchState={matchState} />}
      {tab === 'scorer' && (
        <ScorerConsole
          matchState={matchState}
          players={bootstrap.players}
          onStateUpdate={handleStateUpdate}
        />
      )}
      {tab === 'stats' && <StatsAndDls />}

      <footer className="mt-10 pb-4 text-center text-xs text-slate-500">
        Made by adt&amp;co.
      </footer>
    </div>
  );
}