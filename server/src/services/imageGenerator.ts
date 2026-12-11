const OPENAI_URL = 'https://api.openai.com/v1/images/generations';
const TIMEOUT_MS = 120_000;

export interface GeneratedImage {
  data: Buffer;
  mime: string;
  mock: boolean;
}

/** 生成に失敗したとき GM に見せてよい理由 */
export class ImageGenerationError extends Error {
  constructor(readonly userMessage: string, detail: string) {
    super(detail);
  }
}

/** OPENAI_API_KEY が標準。OPEN_API_SECRET_KEY という名前でも読む */
const apiKey = () => process.env.OPENAI_API_KEY || process.env.OPEN_API_SECRET_KEY || '';

export function isMockMode(): boolean {
  return !apiKey();
}

export function providerLabel(): string {
  return isMockMode() ? 'モック（OPENAI_API_KEY 未設定）' : `OpenAI ${model()} / quality=${quality()}`;
}

const model = () => process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
// パーティーゲームなので待ち時間優先。綺麗さを上げたいときは .env で medium / high に
const quality = () => process.env.OPENAI_IMAGE_QUALITY || 'low';

export async function generateImage(prompt: string): Promise<GeneratedImage> {
  const key = apiKey();
  if (!key) {
    // 生成待ちの雰囲気だけ再現する
    await new Promise(r => setTimeout(r, 1200));
    return { data: Buffer.from(mockImage(prompt)), mime: 'image/svg+xml', mock: true };
  }

  const m = model();
  // gpt-image-2 系は任意サイズ可。画面の枠に合わせて 4:3 にする（それ以外は標準サイズ）
  const size = /^gpt-image-2/.test(m) ? '1536x1152' : '1536x1024';

  const res = await fetch(OPENAI_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: m,
      prompt: buildPrompt(prompt),
      size,
      quality: quality(),
      output_format: 'webp',
      output_compression: 85,
      n: 1,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(err => {
    throw new ImageGenerationError('画像生成サーバーに接続できませんでした（時間切れの可能性があります）', String(err));
  });

  const body = await res.json().catch(() => null) as
    | { data?: { b64_json?: string }[]; error?: { message?: string; code?: string; type?: string } }
    | null;

  if (!res.ok || !body?.data?.[0]?.b64_json) {
    const err = body?.error;
    const detail = `OpenAI ${res.status} ${err?.code ?? ''} ${err?.message ?? ''}`.trim();
    throw new ImageGenerationError(explain(res.status, err?.code, err?.message), detail);
  }

  return { data: Buffer.from(body.data[0].b64_json, 'base64'), mime: 'image/webp', mock: false };
}

/** キーワードを並べただけだと絵が散らかるので、1 枚の絵にまとめるよう指示する。文字は描かせない（答えが漏れる） */
function buildPrompt(keywords: string): string {
  return `A single cohesive, colorful illustration that clearly depicts all of the following elements together in one scene: ${keywords}. Do not include any text, letters, words, captions or signage in the image.`;
}

function explain(status: number, code?: string, message?: string): string {
  if (code === 'moderation_blocked' || /safety|moderation/i.test(message ?? '')) {
    return 'キーワードが安全フィルターに引っかかりました。別のキーワードにしてください';
  }
  if (status === 401) return 'OpenAI の API キーが無効です（server/.env の OPENAI_API_KEY を確認してください）';
  if (status === 403) return 'この API キーでは画像生成モデルを使えません（組織の認証が必要な場合があります）';
  if (status === 429) return 'OpenAI の利用上限か残高不足です。少し待つか、請求設定を確認してください';
  if (status === 404 || code === 'model_not_found') return `モデル ${model()} が見つかりません（OPENAI_IMAGE_MODEL を確認してください）`;
  return '画像の生成に失敗しました。少し待ってからもう一度試してください';
}

/**
 * API キーが無いとき用の抽象画。
 * プロンプトから決まる乱数で図形を並べるだけで、文字は一切描かない（答えが漏れないように）。
 */
function mockImage(prompt: string): string {
  let seed = hash(prompt) || 1;
  const rand = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) % 10_000) / 10_000;
  };
  const palette = ['#b6ed64', '#7658cb', '#ff886d', '#ffd166', '#5cc8c2', '#23251f', '#d3c6ff'];
  const pick = () => palette[Math.floor(rand() * palette.length)];

  const shapes: string[] = [];
  for (let i = 0; i < 14; i++) {
    const x = Math.round(rand() * 640);
    const y = Math.round(rand() * 480);
    const s = Math.round(30 + rand() * 150);
    const fill = pick();
    const op = (0.55 + rand() * 0.4).toFixed(2);
    const kind = rand();
    if (kind < 0.45) {
      shapes.push(`<circle cx="${x}" cy="${y}" r="${s / 2}" fill="${fill}" opacity="${op}"/>`);
    } else if (kind < 0.8) {
      const rot = Math.round(rand() * 90);
      shapes.push(`<rect x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s * (0.4 + rand())}" rx="${s / 6}" fill="${fill}" opacity="${op}" transform="rotate(${rot} ${x} ${y})"/>`);
    } else {
      shapes.push(`<polygon points="${x},${y - s / 2} ${x + s / 2},${y + s / 2} ${x - s / 2},${y + s / 2}" fill="${fill}" opacity="${op}"/>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">
<rect width="640" height="480" fill="#f6f4ee"/>
${shapes.join('\n')}
</svg>`;
}

function hash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) | 0;
  return h;
}
