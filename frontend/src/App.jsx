import { useEffect, useState } from 'react';
import { apiRequest, hasCreatorToken, saveCreatorToken } from './api.js';
import ScheduleView from './components/ScheduleView.jsx';
import ViewerBoard from './components/ViewerBoard.jsx';
import ScorerConsole from './components/ScorerConsole.jsx';
import StatsAndDls from './components/StatsAndDls.jsx';

export default function App() {
  const [tab, setTab] = useState('schedule');
  const [bootstrap, setBootstrap] = useState({ matches: [], teams: [], grounds: [], players: [] });
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [matchState, setMatchState] = useState(null);
  const [apiOnline, setApiOnline] = useState(false);

  async function loadBootstrap() {
    try {
      const data = await apiRequest('/api/bootstrap');
      setBootstrap(data);
      setApiOnline(true);
      if (!selectedMatchId && data.matches.length > 0) {
        setSelectedMatchId(data.matches[0].id);
      }
    } catch {
      setApiOnline(false);
    }
  }

  // Handle shareable viewer links (?match=<id>) and creator handoff links (?match=<id>&scorer=<token>)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const matchParam = Number(params.get('match') || 0);
    const scorerParam = params.get('scorer');

    if (matchParam) {
      setSelectedMatchId(matchParam);
      if (scorerParam) {
        saveCreatorToken(matchParam, scorerParam);
        setTab('scorer');
        // Strip the secret token from the address bar so it isn't leaked in screenshots
        window.history.replaceState({}, '', `/?match=${matchParam}`);
      } else {
        setTab('viewer');
      }
    }
    loadBootstrap();
  }, []);

  // Poll live match state every 2 seconds (replaces WebSocket on Vercel Serverless)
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
          setApiOnline(true);
        }
      } catch (err) {
        if (!active) return;
        if (String(err.message).toLowerCase().includes('not found')) {
          setSelectedMatchId(null);
          setMatchState(null);
          setTab('schedule');
          loadBootstrap();
        } else {
          setApiOnline(false);
        }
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
    await loadBootstrap();
  }

  const canScoreSelected = selectedMatchId ? hasCreatorToken(selectedMatchId) : false;

  return (
    <div className="app-shell">
      <div className="topbar">
        <div className="brand">
          <h1>Innings IQ</h1>
          <p>Live ball-by-ball cricket scoring &amp; career stats</p>
        </div>
        <span className={`badge ${apiOnline ? 'live' : 'off'}`}>
          {apiOnline ? 'LIVE SYNC ON' : 'RECONNECTING'}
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
          {canScoreSelected ? 'Scorer Console' : 'Scorer Console 🔒'}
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
          onOpenViewer={(id) => {
            setSelectedMatchId(id);
            setTab('viewer');
          }}
        />
      )}
      {tab === 'stats' && <StatsAndDls />}

      <footer className="muted" style={{ marginTop: 28, textAlign: 'center', fontSize: 12 }}>
        Made by adt&amp;co.
      </footer>
    </div>
  );
}