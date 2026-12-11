import { useEffect, useRef, useState } from 'react';
import { HALF_TIME_RATIO, type AnswerResult, type RoomState } from '../../../../shared/protocol';
import { socket, toast, useGame } from '../../game/store';
import { sound } from '../../game/sound';
import { GameImage, Scoreboard, Slots, TimerBar, useRemaining } from '../../components/ui';

interface Guess { text: string; result: AnswerResult }

const FEEDBACK: Record<AnswerResult, string> = {
  correct: '正解！',
  close: '惜しい！あと1文字',
  wrong: 'ちがうみたい',
  taken: 'もう当てられています',
  duplicate: 'さっき答えました',
};

function Answering({ room, meId }: { room: RoomState; meId: string }) {
  const { deadline } = useGame();
  const round = room.round!;
  const remaining = useRemaining(deadline);
  const isGm = room.gameMasterId === meId;
  const isSpectator = !!room.players.find(p => p.id === meId)?.spectator;
  const gm = room.players.find(p => p.id === room.gameMasterId);
  const [flash, setFlash] = useState<{ key: number; word: string; points: number } | null>(null);

  // 他の人の正解・ヒントの通知
  useEffect(() => {
    const myName = room.players.find(p => p.id === meId)?.name;
    const onClaimed = ({ playerName, word }: { playerName: string; word: string }) => {
      if (playerName === myName) return;
      sound.ding();
      toast(`${playerName}さんが「${word}」を当てた！`, 'good');
    };
    const onHint = ({ text }: { text: string }) => { sound.close(); if (!isGm) toast(`ヒント：${text}`, 'info', 4000); };
    socket.on('round:claimed', onClaimed);
    socket.on('round:hint', onHint);
    return () => { socket.off('round:claimed', onClaimed); socket.off('round:hint', onHint); };
  }, [room.players, meId, isGm]);

  // ラウンド開始音・残り 5 秒のカウント・後半突入の告知
  const lastSecond = useRef<number | null>(null);
  useEffect(() => { sound.start(); }, [round.number]);
  useEffect(() => {
    const sec = Math.ceil(remaining);
    if (lastSecond.current === sec) return;
    const prev = lastSecond.current;
    lastSecond.current = sec;
    if (prev === null) return;
    if (sec <= 5 && sec > 0) sound.tick();
    const half = Math.ceil(round.timeLimit * HALF_TIME_RATIO);
    if (prev > half && sec <= half && !isGm) toast('後半戦！文字数が公開されました（正解は1点）', 'info', 3200);
  }, [remaining, round.timeLimit, isGm]);

  const claimed = round.slots.filter(s => s.claimedBy).length;

  return (
    <div className="play">
      <header className="play-head">
        <div>
          <p className="eyebrow">ラウンド {round.number} ・ GM {gm?.name ?? '-'}</p>
          <h2>{isGm ? 'みんなが推理中…' : isSpectator ? '観戦中：みんなが推理しています' : 'この絵のキーワードは？'}</h2>
        </div>
        <div className="play-progress"><b>{claimed}</b> / {round.slots.length}</div>
      </header>
      <TimerBar remaining={remaining} total={round.timeLimit} />

      <div className="play-body">
        <GameImage src={round.imageUrl} mock={room.isMockImage}>
          {flash && (
            <div key={flash.key} className="flash" onAnimationEnd={() => setFlash(null)}>
              <span className="flash-ring" />
              <span className="flash-text">正解！</span>
              <span className="flash-sub">「{flash.word}」 +{flash.points}点</span>
            </div>
          )}
        </GameImage>

        <aside className="play-side">
          <Slots slots={round.slots} />
          {round.hints.length > 0 && (
            <div className="hints">
              <p className="eyebrow">ヒント</p>
              <ul>{round.hints.map((h, i) => <li key={i}>{h}</li>)}</ul>
            </div>
          )}
          {isGm
            ? <GmPanel />
            : isSpectator
            ? <p className="spectator-note">👀 観戦中です。答えは結果発表まで見えません</p>
            : <AnswerBox disabled={remaining <= 0} onCorrect={(word, points) => setFlash({ key: Date.now(), word, points })} />}
          <details className="mini-board" open={isSpectator || undefined}>
            <summary>スコアを見る</summary>
            <Scoreboard players={room.players} target={room.settings.targetScore} meId={meId} />
          </details>
        </aside>
      </div>
    </div>
  );
}

function AnswerBox({ disabled, onCorrect }: { disabled: boolean; onCorrect: (word: string, points: number) => void }) {
  const [text, setText] = useState('');
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [shake, setShake] = useState<AnswerResult | null>(null);
  const onCorrectRef = useRef(onCorrect);
  onCorrectRef.current = onCorrect;
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onResult = ({ text: sent, result, word, points }: { text: string; result: AnswerResult; word?: string; points?: number }) => {
      setGuesses(g => [{ text: result === 'correct' || result === 'taken' ? word ?? sent : sent, result }, ...g].slice(0, 12));
      if (result === 'correct') {
        sound.fanfare();
        onCorrectRef.current(word ?? sent, points ?? 1);
      } else {
        if (result === 'close') sound.close(); else sound.wrong();
        setShake(result);
        setTimeout(() => setShake(null), 500);
      }
    };
    socket.on('answer:result', onResult);
    return () => { socket.off('answer:result', onResult); };
  }, []);

  const submit = () => {
    const t = text.trim();
    if (!t || disabled) return;
    socket.emit('round:answer', { text: t });
    setText('');
    input.current?.focus();
  };

  const latest = guesses[0];
  return (
    <div className="answer">
      <div className={`answer-row ${shake ? `shake shake-${shake}` : ''}`}>
        <input ref={input} className="input input-lg" value={text} placeholder="キーワードを1つずつ入力"
          maxLength={60} autoFocus disabled={disabled} enterKeyHint="send"
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }} />
        <button className="btn btn-primary" disabled={disabled || !text.trim()} onClick={submit}>回答</button>
      </div>
      <p className={`feedback feedback-${latest?.result ?? 'none'}`} aria-live="polite">
        {latest ? FEEDBACK[latest.result] : 'ひらがな・カタカナ、全角・半角の違いは気にしなくてOK'}
      </p>
      {guesses.length > 0 && (
        <ul className="guesses">
          {guesses.map((g, i) => <li key={i} className={`guess guess-${g.result}`}>{g.text}</li>)}
        </ul>
      )}
    </div>
  );
}

function GmPanel() {
  const [hint, setHint] = useState('');
  const send = () => {
    if (!hint.trim()) return;
    socket.emit('round:hint', { text: hint.trim() });
    setHint('');
  };
  return (
    <div className="gm-panel">
      <p className="eyebrow">ヒントを出す</p>
      <div className="answer-row">
        <input className="input" value={hint} maxLength={60} placeholder="例：1つ目は動物です"
          onChange={e => setHint(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) send(); }} />
        <button className="btn btn-secondary" disabled={!hint.trim()} onClick={send}>送信</button>
      </div>
      <button className="btn btn-ghost btn-block" onClick={() => {
        if (confirm('このラウンドを締め切って答え合わせに進みますか？')) socket.emit('round:end-early');
      }}>締め切って答え合わせ</button>
    </div>
  );
}

export default Answering;
