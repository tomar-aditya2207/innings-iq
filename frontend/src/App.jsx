import { useEffect, useState } from 'react';
import { apiRequest } from './api.js';
import ScheduleView from './components/ScheduleView.jsx';
import ViewerBoard from './components/ViewerBoard.jsx';
import ScorerConsole from './components/ScorerConsole.jsx';
import StatsAndDls from './components/StatsAndDls.jsx';

export default function App() {
  const [tab, setTab] = useState('schedule');
  const [bootstrap, setBootstrap] = useState({ matches: [], teams: [], grounds: [], players: [] });
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [matchState, setMatchState] = useState(null);
  const [wsOnline, setWsOnline] = useState(false);

  async function loadBootstrap() {
    const data = await apiRequest('/api/bootstrap');
    setBootstrap(data);
    if (!selectedMatchId && data.matches.length > 0) {
      setSelectedMatchId(data.matches[0].id);
    }
  }

  useEffect(() => {
    loadBootstrap().catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedMatchId) {
      setMatchState(null);
      return;
    }

    let active = true;
    async function poll() {
      try {
        const data = await apiRequest(`/api/matches/${selectedMatchId}`);
        if (active) {
          setMatchState(data);
          setWsOnline(true);
        }
      } catch {
        if (active) setWsOnline(false);
      }
    }

    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedMatchId]);

  async function handleMatchTerminated(deletedId) {
    if (Number(selectedMatchId) === Number(deletedId)) {
      setSelectedMatchId(null);
      setMatchState(null);
    }
    setTab('schedule');
    await loadBootstrap().catch(() => {});
  }

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand">
          <h1>Innings IQ</h1>
          <p>Live ball-by-ball cricket scoring &amp; career stats</p>
        </div>
        <span className={`badge ${wsOnline ? 'live' : 'off'}`}>
          {wsOnline ? 'LIVE SYNC ON' : 'RECONNECTING'}
        </span>
      </div>

      <div className="tabs">
        <button className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}>
          Schedule &amp; Teams
        </button>
        <button className={tab === 'viewer' ? 'active' : ''} onClick={() => setTab('viewer')}>
          Live Scoreboard
        </button>
        <button className={tab === 'scorer' ? 'active' : ''} onClick={() => setTab('scorer')}>
          Scorer Console
        </button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>
          Career Stats &amp; DLS
        </button>
      </div>

      {tab === 'schedule' && (
        <ScheduleView
          bootstrap={bootstrap}
          onRefresh={loadBootstrap}
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
            setTab('viewer');
          }}
          onOpenScorer={(id) => {
            setSelectedMatchId(id);
            setTab('scorer');
          }}
        />
      )}
      {tab === 'viewer' && <ViewerBoard matchState={matchState} />}
      {tab === 'scorer' && (
        <ScorerConsole
          matchState={matchState}
          players={bootstrap.players}
          onStateUpdate={setMatchState}
          onMatchTerminated={handleMatchTerminated}
        />
      )}
      {tab === 'stats' && <StatsAndDls />}

      <footer className="muted" style={{ marginTop: 28, textAlign: 'center', fontSize: 12 }}>
        Made by adt&amp;co.
      </footer>
    </div>
  );
}