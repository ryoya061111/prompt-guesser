import { TARGET_SCORE_OPTIONS, TIME_LIMIT_OPTIONS, type PublicPlayer, type RoomState, type Settings } from '../../../../shared/protocol';
import { setSpectator, socket } from '../../game/store';
import { Invite } from '../../components/ui';

function Lobby({ room, meId }: { room: RoomState; meId: string }) {
  const me = room.players.find(p => p.id === meId);
  const isHost = !!me?.isHost;
  const s = room.settings;
  const update = (patch: Partial<Settings>) => socket.emit('room:settings', patch);
  const players = room.players.filter(p => !p.spectator);
  const spectators = room.players.filter(p => p.spectator);
  const enough = players.filter(p => p.connected).length >= 2;

  return (
    <div className="grid-2">
      <section className="card">
        <Invite roomId={room.id} />
      </section>

      <section className="card">
        <h2 className="card-title">プレイヤー <span className="count">{players.length}</span></h2>
        <Members list={players} meId={meId} />
        {spectators.length > 0 && (
          <>
            <h2 className="card-title spectator-title">観戦 <span className="count">{spectators.length}</span></h2>
            <Members list={spectators} meId={meId} />
          </>
        )}
        {me && (
          <button className="btn btn-ghost btn-sm spectate-toggle" onClick={() => setSpectator(!me.spectator)}>
            {me.spectator ? 'プレイヤーとして参加する' : '観戦に回る'}
          </button>
        )}
      </section>

      <section className="card span-2">
        <h2 className="card-title">ルール</h2>
        <div className="settings">
          <Setting label="目標ポイント" disabled={!isHost}
            options={TARGET_SCORE_OPTIONS.map(n => ({ value: n, label: `${n}点` }))}
            value={s.targetScore} onChange={v => update({ targetScore: v })} />
          <Setting label="制限時間" disabled={!isHost}
            options={TIME_LIMIT_OPTIONS.map(n => ({ value: n, label: `${n}秒` }))}
            value={s.timeLimit} onChange={v => update({ timeLimit: v })} />
          <Setting label="出題者（GM）" disabled={!isHost}
            options={[{ value: true, label: '毎ラウンド交代' }, { value: false, label: '最初のGMで固定' }]}
            value={s.rotateGameMaster} onChange={v => update({ rotateGameMaster: v })} />
        </div>
        <p className="muted small rule-note">
          正解すると前半は<b>2点</b>、後半は<b>1点</b>。
          {s.rotateGameMaster ? 'GMも当ててもらえたキーワード1つにつき1点もらえます。' : 'GM固定のときGMは得点しません。'}
          後半になると、キーワードの文字数が公開されます。
        </p>

        {isHost ? (
          <button className="btn btn-primary btn-block btn-lg" disabled={!enough} onClick={() => socket.emit('game:start')}>
            {enough ? 'ゲームを始める' : 'プレイヤーが2人以上必要です（観戦者は数えません）'}
          </button>
        ) : (
          <p className="waiting">ホストがゲームを始めるのを待っています…</p>
        )}
      </section>
    </div>
  );
}

function Members({ list, meId }: { list: PublicPlayer[]; meId: string }) {
  return (
    <ul className="members">
      {list.map(p => (
        <li key={p.id} className={`${p.connected ? '' : 'is-away'} ${p.spectator ? 'is-spectator' : ''}`}>
          <span className="avatar" aria-hidden>{p.spectator ? '👀' : [...p.name][0]}</span>
          <span className="grow">{p.name}{p.id === meId && <span className="muted">（あなた）</span>}</span>
          {p.isHost && <span className="tag">ホスト</span>}
          {!p.connected && <span className="tag">離席</span>}
        </li>
      ))}
    </ul>
  );
}

function Setting<T extends string | number | boolean>({ label, options, value, onChange, disabled }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; disabled: boolean;
}) {
  return (
    <div className="setting">
      <span className="setting-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(o => (
          <button key={String(o.value)} role="radio" aria-checked={o.value === value}
            className={o.value === value ? 'on' : ''} disabled={disabled} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default Lobby;
