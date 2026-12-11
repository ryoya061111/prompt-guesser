import { leaveRoom, useGame } from './game/store';
import { MuteButton, Toasts } from './components/ui';
import Home from './pages/Home';
import Lobby from './pages/room/Lobby';
import Composing from './pages/room/Composing';
import Answering from './pages/room/Answering';
import Reveal from './pages/room/Reveal';
import './App.css';

function App() {
  const { session, room, connected, resuming } = useGame();
  const inRoom = session && room && room.id === session.roomId;

  const leave = () => {
    if (!confirm('ルームから退出しますか？（得点は失われます）')) return;
    leaveRoom();
    history.replaceState(null, '', '/');
  };

  let body: React.ReactNode;
  if (!session) body = <Home />;
  else if (!inRoom) body = <Loading text={resuming || !connected ? 'ルームに再接続しています…' : '読み込み中…'} />;
  else {
    const props = { room, meId: session.playerId };
    switch (room.phase) {
      case 'lobby': body = <Lobby {...props} />; break;
      case 'composing':
      case 'generating': body = <Composing {...props} />; break;
      case 'answering': body = <Answering {...props} />; break;
      case 'reveal':
      case 'finished': body = <Reveal {...props} />; break;
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>?</span>
          Prompt Guesser
        </div>
        <div className="topbar-right">
          {inRoom && <span className="room-chip">ルーム <b>{room.id}</b></span>}
          {inRoom && room.players.find(p => p.id === session.playerId)?.spectator && <span className="tag tag-watch">観戦中</span>}
          <MuteButton />
          {session && <button className="btn btn-ghost btn-sm" onClick={leave}>退出</button>}
        </div>
      </header>
      {!connected && session && <div className="offline">接続が切れました。再接続しています…</div>}
      <main>{body}</main>
      <Toasts />
    </div>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <section className="card center-card">
      <div className="painter" aria-hidden><span /><span /><span /></div>
      <p className="muted">{text}</p>
    </section>
  );
}

export default App;
