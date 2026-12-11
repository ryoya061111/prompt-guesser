import { useState } from 'react';
import { MAX_NAME_LENGTH } from '../../../shared/protocol';
import { createRoom, joinRoom, savedName, useGame } from '../game/store';

function Home() {
  const invited = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, 4);
  const { connected } = useGame();
  const [name, setName] = useState(savedName);
  const [roomId, setRoomId] = useState(invited);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [spectator, setSpectator] = useState(false);

  const run = async (action: () => Promise<string | null>) => {
    if (!name.trim()) return setError('名前を入力してください');
    setBusy(true);
    const err = await action();
    setBusy(false);
    if (err) setError(err);
  };

  const join = () => {
    if (roomId.length !== 4) return setError('4文字のルームIDを入力してください');
    run(() => joinRoom(roomId, name.trim(), spectator));
  };

  return (
    <div className="home">
      <section className="hero">
        <p className="eyebrow">AI画像 × 連想ゲーム</p>
        <h1>その絵、<br />どんな<mark>プロンプト</mark>？</h1>
        <p className="lead">
          GMがこっそり決めたキーワードから、AIが1枚の絵を描きます。<br />
          絵をよく見て、元になったキーワードを早い者勝ちで当てましょう。
        </p>
        <ol className="how">
          <li><b>1</b>GMがキーワードを1〜5個決める</li>
          <li><b>2</b>AIがそれを1枚の画像にする</li>
          <li><b>3</b>前半に当てると2点、後半は1点</li>
        </ol>
      </section>

      <section className="card entry">
        <label className="field">
          <span>プレイヤー名</span>
          <input
            className="input"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            placeholder="例：たろう"
            onChange={e => { setName(e.target.value); setError(''); }}
            autoFocus={!savedName()}
          />
        </label>

        <label className="check">
          <input type="checkbox" checked={spectator} onChange={e => setSpectator(e.target.checked)} />
          <span>観戦として入る<small>回答もGMもせず、進行を見るだけ（答えは見えません）</small></span>
        </label>

        {invited ? (
          <>
            <p className="muted small">ルーム <b className="mono">{invited}</b> に招待されています</p>
            <button className="btn btn-primary btn-block" disabled={busy || !connected} onClick={join}>{spectator ? '観戦する' : '参加する'}</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary btn-block" disabled={busy || !connected} onClick={() => run(() => createRoom(name.trim(), spectator))}>
              ルームを作る
            </button>
            <div className="divider"><span>または</span></div>
            <div className="join-row">
              <input
                className="input input-code"
                value={roomId}
                maxLength={4}
                placeholder="ID"
                aria-label="ルームID"
                onChange={e => { setRoomId(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(''); }}
                onKeyDown={e => e.key === 'Enter' && join()}
              />
              <button className="btn btn-secondary" disabled={busy || !connected} onClick={join}>参加</button>
            </div>
          </>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        {!connected && <p className="muted small">サーバーに接続中…</p>}
      </section>
    </div>
  );
}

export default Home;
