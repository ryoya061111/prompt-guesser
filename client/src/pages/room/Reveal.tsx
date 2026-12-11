import { useEffect } from 'react';
import type { RoomState } from '../../../../shared/protocol';
import { socket } from '../../game/store';
import { sound } from '../../game/sound';
import { GameImage, Scoreboard, Slots } from '../../components/ui';

const STAMP = {
  timeup: { text: '時間切れ！', cls: 'stamp-timeup' },
  cleared: { text: '全問クリア！', cls: 'stamp-cleared' },
  skipped: { text: '締め切り', cls: 'stamp-skipped' },
} as const;

function Reveal({ room, meId }: { room: RoomState; meId: string }) {
  const round = room.round!;
  const finished = room.phase === 'finished';
  const stamp = STAMP[round.endReason ?? 'timeup'];
  const me = room.players.find(p => p.id === meId);
  const next = room.players.find(p => p.id === room.nextGameMasterId);
  // 観戦者はホストでない限り進行ボタンを出さない
  const canAdvance = !!me && (me.isHost || (!me.spectator && (me.id === room.gameMasterId || me.id === room.nextGameMasterId)));

  useEffect(() => {
    if (finished) sound.fanfare();
    else if (round.endReason === 'cleared') sound.start();
    else sound.timeUp();
  }, [finished, round.endReason]);

  return (
    <div className="reveal">
      {finished ? <Podium room={room} meId={meId} /> : (
        <div className={`stamp ${stamp.cls}`}>{stamp.text}</div>
      )}

      <div className="play-body">
        <GameImage src={round.imageUrl} mock={room.isMockImage} />
        <aside className="play-side">
          <p className="eyebrow">ラウンド {round.number} の答え</p>
          <Slots slots={round.slots} />
          {round.slots.some(s => !s.claimedBy) && (
            <p className="muted small">色のついていないキーワードは、誰も当てられませんでした</p>
          )}
        </aside>
      </div>

      <section className="card">
        <h2 className="card-title">スコア <span className="muted small">{room.settings.targetScore}点先取</span></h2>
        <Scoreboard players={room.players} target={room.settings.targetScore} meId={meId} showGain />
      </section>

      <div className="reveal-actions">
        {finished ? (
          me?.isHost
            ? <button className="btn btn-primary btn-lg btn-block" onClick={() => socket.emit('game:rematch')}>ロビーに戻ってもう一度</button>
            : <p className="waiting">ホストの操作を待っています…</p>
        ) : (
          <>
            <p className="muted">次のGM：<b>{next?.name ?? '-'}</b>{next?.id === meId && '（あなた）'}</p>
            {canAdvance
              ? <button className="btn btn-primary btn-lg btn-block" onClick={() => socket.emit('round:next')}>次のラウンドへ</button>
              : <p className="waiting">次のラウンドの開始を待っています…</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Podium({ room, meId }: { room: RoomState; meId: string }) {
  const winners = room.players.filter(p => room.winners.includes(p.id));
  const iWon = room.winners.includes(meId);
  return (
    <div className="podium">
      <div className="confetti" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</div>
      <p className="eyebrow">ゲーム終了</p>
      <h2 className="podium-title">{winners.map(w => w.name).join('・')}さんの勝ち！</h2>
      <p className="muted">{iWon ? 'おめでとうございます！' : `${winners[0]?.score ?? 0}点で優勝しました`}</p>
    </div>
  );
}

export default Reveal;
