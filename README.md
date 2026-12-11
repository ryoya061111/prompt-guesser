# Prompt Guesser

GM が決めたキーワードから AI が 1 枚の絵を描き、プレイヤーは絵を見て元のキーワードを早い者勝ちで当てるパーティーゲーム。

## 起動

```bash
npm install --prefix server && npm install --prefix client && npm install

# 開発（server :3001 + Vite :5173）
npm run dev

# 本番（client をビルドしてサーバー 1 つで配信。:3001 だけ開けばよい）
npm run build
npm start
```

同じ Wi-Fi のスマホからは `http://<PCのIP>:5173`（本番は `:3001`）で参加できます。ロビーに招待 URL と QR が出ます。
Windows のファイアウォールで Node.js の受信を許可してください。

`server/.env` に `OPENAI_API_KEY` が無いときは、答えが写らない抽象画のモック画像で動きます。

## ルール

- ホストがルームを作り、2 人以上でスタート
- GM はキーワードを 1〜5 個入力（`猫 / ねこ / cat` のように `/` で別名を追加可能。英語の別名があれば画像生成にはそれを使う）
- 正解：制限時間の前半は 2 点、後半は 1 点。後半になるとキーワードの文字数が公開される
- GM 交代ありのときは、当ててもらえたキーワード 1 つにつき GM にも 1 点
- 目標点に誰かが届いたラウンドで終了（同点は全員優勝）
- 判定はひらがな／カタカナ、全角／半角、大文字／小文字、記号・空白の違いを無視。1 文字違いは「惜しい！」と表示

## 構成

```
shared/protocol.ts          サーバー・クライアント共通の型と定数
server/src/game/Room.ts      ルームの状態と進行（タイマー・得点・GM 交代・再接続猶予）
server/src/game/keywords.ts  表記ゆれの正規化・別名・惜しい判定
server/src/socket/handlers.ts Socket.IO イベント → Room の呼び出し
server/src/index.ts          HTTP（画像配信 /api/rooms/:id/image/:imageId、LAN IP /api/info、client 配信）
client/src/game/store.ts     接続・セッション復帰・状態ストア
client/src/pages/room/*      フェーズごとの画面（Lobby / Composing / Answering / Reveal）
```

サーバーはフェーズが変わるたびに各プレイヤー向けの状態（`room:state`）を丸ごと配信し、クライアントはそれを描画するだけです。
リロードしても `sessionStorage` のトークンで同じ席に戻れます（切断から 60 秒間は席を保持）。
