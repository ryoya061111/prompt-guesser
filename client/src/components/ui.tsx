import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { KeywordSlot, PublicPlayer } from '../../../shared/protocol';
import { useGame, type Toast } from '../game/store';
import { toggleMuted, useMuted } from '../game/sound';

/** 締め切りまでの残り秒（小数）。100ms ごとに更新 */
export function useRemaining(deadline: number | null): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (deadline == null) return;
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, [deadline]);
  return deadline == null ? 0 : Math.max(0, (deadline - now) / 1000);
}

export function TimerBar({ remaining, total }: { remaining: number; total: number }) {
  const ratio = Math.min(1, remaining / total);
  const level = ratio > 0.5 ? 'ok' : ratio > 0.2 ? 'mid' : 'low';
  return (
    <div className={`timer timer-${level}`}>
      <div className="timer-track"><div className="timer-fill" style={{ transform: `scaleX(${ratio})` }} /></div>
      <span className="timer-num">{Math.ceil(remaining)}</span>
    </div>
  );
}

export function Slots({ slots, showOwner = true }: { slots: KeywordSlot[]; showOwner?: boolean }) {
  return (
    <ol className="slots">
      {slots.map((s, i) => (
        <li key={i} className={`slot ${s.claimedBy ? 'slot-claimed' : s.word ? 'slot-open' : ''}`}>
          <span className="slot-no">{i + 1}</span>
          <span className="slot-word">
            {s.word ?? (s.length ? '○'.repeat(s.length) : '？？？')}
          </span>
          {showOwner && s.claimedBy && <span className="slot-by">{s.claimedBy}</span>}
          {!s.word && s.length && <span className="slot-len">{s.length}文字</span>}
        </li>
      ))}
    </ol>
  );
}

export function Scoreboard({ players, target, meId, showGain = false }: {
  players: PublicPlayer[]; target: number; meId?: string; showGain?: boolean;
}) {
  const sorted = players.filter(p => !p.spectator).sort((a, b) => b.score - a.score);
  const top = sorted[0]?.score ?? 0;
  return (
    <ul className="board">
      {sorted.map(p => (
        <li key={p.id} className={`board-row ${p.id === meId ? 'is-me' : ''} ${p.connected ? '' : 'is-away'}`}>
          <span className="board-name">
            {p.score > 0 && p.score === top && <span className="crown" aria-label="首位">♛</span>}
            {p.name}
            {p.isGameMaster && <span className="tag tag-gm">GM</span>}
            {!p.connected && <span className="tag">離席</span>}
          </span>
          <span className="board-bar"><span style={{ width: `${Math.min(100, (p.score / target) * 100)}%` }} /></span>
          <span className="board-score">
            {showGain && p.lastGain > 0 && <span className="gain">+{p.lastGain}</span>}
            {p.score}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function GameImage({ src, mock, children }: { src: string | null; mock?: boolean; children?: React.ReactNode }) {
  return (
    <div className="image-frame">
      {src ? <img key={src} src={src} alt="AI が生成した出題画像" /> : <div className="image-empty" />}
      {mock && <span className="mock-badge">モック画像</span>}
      {children}
    </div>
  );
}

export function Toasts() {
  const { toasts } = useGame();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t: Toast) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.message}</div>)}
    </div>
  );
}

export function MuteButton() {
  const muted = useMuted();
  return (
    <button className="icon-btn" onClick={toggleMuted} aria-label={muted ? '音を出す' : 'ミュート'} title={muted ? '音を出す' : 'ミュート'}>
      {muted ? '🔇' : '🔊'}
    </button>
  );
}

/** 招待 URL と QR。localhost で開いているときは LAN の IP に置き換える */
export function Invite({ roomId }: { roomId: string }) {
  const [url, setUrl] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let host = location.host;
    const finish = (h: string) => {
      const u = `${location.protocol}//${h}/?room=${roomId}`;
      setUrl(u);
      QRCode.toDataURL(u, { margin: 1, width: 240, color: { dark: '#23251f', light: '#fffefa' } }).then(setQr).catch(() => {});
    };
    if (/^(localhost|127\.0\.0\.1)(:|$)/.test(host)) {
      fetch('/api/info').then(r => r.json()).then((info: { lanAddresses: string[] }) => {
        const ip = info.lanAddresses[0];
        if (ip) host = host.replace(/^[^:]+/, ip);
        finish(host);
      }).catch(() => finish(host));
    } else {
      finish(host);
    }
  }, [roomId]);

  const copy = async () => {
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="invite">
      <div>
        <p className="eyebrow">ルームID</p>
        <p className="room-code">{roomId}</p>
        <p className="muted small">同じWi-Fiの端末でQRを読むか、URLを開いてください</p>
        {url && (
          <button className="link-chip" onClick={copy} title="クリックでコピー">
            {copied ? 'コピーしました' : url.replace(/^https?:\/\//, '')}
          </button>
        )}
      </div>
      {qr && <img className="qr" src={qr} alt="参加用QRコード" />}
    </div>
  );
}
