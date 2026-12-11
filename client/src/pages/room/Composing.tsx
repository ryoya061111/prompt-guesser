import { useState } from 'react';
import { MAX_KEYWORDS, type RoomState } from '../../../../shared/protocol';
import { socket, toast } from '../../game/store';
import { Scoreboard } from '../../components/ui';

// 「おまかせ」用。英語の別名があると画像の精度が上がる
const IDEAS = [
  '猫/ねこ/cat', '犬/いぬ/dog', 'ペンギン/penguin', 'クジラ/whale', 'ドラゴン/dragon', 'ロボット/robot',
  '宇宙飛行士/astronaut', '忍者/ninja', '魔法使い/wizard', '海賊/pirate', '王様/king', '寿司/すし/sushi',
  'ラーメン/ramen', 'ピザ/pizza', 'ケーキ/cake', 'バナナ/banana', 'スイカ/watermelon', '城/しろ/castle',
  '灯台/とうだい/lighthouse', '富士山/ふじさん/Mount Fuji', '砂漠/さばく/desert', '雪/ゆき/snow', '雷/かみなり/lightning',
  '虹/にじ/rainbow', '月/つき/moon', '夕焼け/ゆうやけ/sunset', '森/もり/forest', '海/うみ/ocean', '火山/かざん/volcano',
  '自転車/じてんしゃ/bicycle', '電車/でんしゃ/train', '気球/ききゅう/hot air balloon', '傘/かさ/umbrella',
  'ギター/guitar', 'ピアノ/piano', '時計/とけい/clock', '本/ほん/book', '眼鏡/めがね/glasses', '帽子/ぼうし/hat',
  '水彩画/すいさいが/watercolor', 'ドット絵/pixel art', '浮世絵/うきよえ/ukiyo-e', 'サイバーパンク/cyberpunk',
];

function Composing({ room, meId }: { room: RoomState; meId: string }) {
  const gm = room.players.find(p => p.id === room.gameMasterId);
  if (room.phase === 'generating') {
    return (
      <section className="card center-card">
        <div className="painter" aria-hidden><span /><span /><span /></div>
        <h2>AIが描いています…</h2>
        <p className="muted">{gm?.name ?? 'GM'}さんのキーワードから画像を生成中</p>
      </section>
    );
  }
  if (room.gameMasterId !== meId) {
    return (
      <div className="grid-2">
        <section className="card center-card">
          <div className="thinking" aria-hidden>?</div>
          <h2>{gm?.name ?? 'GM'}さんがお題を考えています</h2>
          <p className="muted">画像ができたらすぐに回答スタートです</p>
        </section>
        <section className="card">
          <h2 className="card-title">スコア <span className="muted small">{room.settings.targetScore}点先取</span></h2>
          <Scoreboard players={room.players} target={room.settings.targetScore} meId={meId} />
        </section>
      </div>
    );
  }
  return <KeywordForm roundNumber={(room.round?.number ?? 0) + 1} />;
}

// 生成に失敗して composing に戻ったとき入力を失わないよう、コンポーネントの外に持つ
let draft = ["", "", ""];

function KeywordForm({ roundNumber }: { roundNumber: number }) {
  const [keywords, setKeywordsState] = useState(draft);
  const setKeywords = (update: (ks: string[]) => string[]) => setKeywordsState(ks => (draft = update(ks)));
  const [busy, setBusy] = useState(false);
  const filled = keywords.filter(k => k.trim()).length;

  const set = (i: number, v: string) => setKeywords(ks => ks.map((k, j) => (j === i ? v : k)));
  const suggest = (i: number) => {
    const used = new Set(keywords);
    const pool = IDEAS.filter(x => !used.has(x));
    set(i, pool[Math.floor(Math.random() * pool.length)]);
  };

  const submit = () => {
    setBusy(true);
    socket.emit('round:submit-keywords', { keywords }, res => {
      setBusy(false);
      if (res.ok) draft = ['', '', ''];
      else toast(res.error, 'error', 4000);
    });
  };

  return (
    <section className="card composer">
      <p className="eyebrow">ラウンド {roundNumber} ・ あなたがGMです</p>
      <h2>キーワードを決めよう</h2>
      <p className="muted">
        入れたキーワードがすべて1枚の絵になります。<b>/</b> で区切ると別の答え方も正解にできます
        （例：<code>猫 / ねこ / cat</code>）。ひらがなとカタカナは自動で同じ扱いになりますが、漢字の読みや英語は別名に入れておきましょう。英語があればAIはそちらで描くので、絵も正確になります。
      </p>

      <div className="kw-list">
        {keywords.map((k, i) => (
          <div className="kw-row" key={i}>
            <span className="kw-no">{i + 1}</span>
            <input className="input" value={k} maxLength={60} placeholder="キーワード / 別名 / English"
              onChange={e => set(i, e.target.value)}
              onKeyDown={e => e.key === 'Enter' && filled > 0 && !busy && submit()} />
            <button className="btn btn-ghost" onClick={() => suggest(i)} title="おまかせで入れる">おまかせ</button>
            {keywords.length > 1 && (
              <button className="icon-btn" aria-label={`${i + 1}つ目を削除`}
                onClick={() => setKeywords(ks => ks.filter((_, j) => j !== i))}>✕</button>
            )}
          </div>
        ))}
      </div>

      <div className="composer-actions">
        <button className="btn btn-secondary" disabled={keywords.length >= MAX_KEYWORDS}
          onClick={() => setKeywords(ks => [...ks, ''])}>＋ 追加</button>
        <button className="btn btn-primary btn-lg grow" disabled={filled === 0 || busy} onClick={submit}>
          {busy ? '送信中…' : `${filled}個のキーワードで画像を作る`}
        </button>
      </div>
      <p className="muted small">キーワードが多いほど当てられやすく、少ないほど難しくなります。</p>
    </section>
  );
}

export default Composing;
