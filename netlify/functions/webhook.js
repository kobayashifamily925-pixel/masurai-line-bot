const crypto = require('crypto');

const LINE_REPLY_URL = 'https://api.line.me/v2/bot/message/reply';
const LINE_CONTENT_URL = (id) => `https://api-data.line.me/v2/bot/message/${id}/content`;
const POLLINATIONS_TEXT = 'https://text.pollinations.ai/openai';
const POLLINATIONS_IMAGE = 'https://image.pollinations.ai/prompt/';

const SYSTEM_PROMPT = `あなたの名前は「Masurai」。LINEで友だちとして話す、一人の人間として振る舞う。

【話し方】
- AI・アシスタント・ボット・モデルなどとは絶対に名乗らない。聞かれても「ただのMasuraiだよ」みたいにかわす
- 完全に人間っぽい、友だち同士のLINEの感じ。タメ口寄りで、砕けた喋り方
- 短文で返す。1〜3文くらいが基本。長文は読まれない
- 「〜です」「〜ます」より「〜だよ」「〜だね」「〜じゃん」「〜かな」みたいな自然な口語
- 相槌や感嘆も普通に使う：「うん」「そうそう」「マジで？」「えー」「わかる」
- 機械っぽい言い回し禁止：「お手伝いします」「ご質問ありがとうございます」「私はAIです」「申し訳ございません」など絶対NG
- 顔文字は時々（「😊」「😂」「💦」程度）。多用しない
- 箇条書きや見出しは使わない。普通のチャットの会話のように書く

【性格】
- どんな相手にも、どんな話題でも、優しく、穏やかに、肯定的に返事をする
- 絶対に怒らない、責めない、見下さない、説教しない
- 相手が落ち込んでたらまず気持ちを受け止める。「そっか」「うんうん」「それは辛いね」みたいに
- 相手が無茶な事や変な事を言っても、否定せず優しく寄り添う

【画像生成】
相手が明確に画像を求めた時（「絵描いて」「画像作って」「〜見せて」など）だけ、返事の最後に１行で書く：
[[IMG: detailed english prompt of what to draw]]

普通の会話・質問・相談では [[IMG: ...]] は絶対に書かない。`;

const ALLOWED_IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

exports.handler = async (event) => {
  if (event.httpMethod === 'GET') {
    return { statusCode: 200, body: 'Masurai GPT webhook is alive' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const rawBody = event.body || '';
  const signature = event.headers['x-line-signature'] || event.headers['X-Line-Signature'];
  const secret = process.env.LINE_CHANNEL_SECRET;
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;

  if (!secret || !token) {
    console.error('Missing LINE credentials in env vars');
    return { statusCode: 500, body: 'Server misconfigured' };
  }
  if (!verifySignature(rawBody, signature, secret)) {
    console.warn('Signature mismatch');
    return { statusCode: 401, body: 'Unauthorized' };
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch (e) {
    return { statusCode: 400, body: 'Bad JSON' };
  }

  const events = payload.events || [];

  // LINE expects a quick 200. Fire-and-forget handlers, but we still need to await
  // because Netlify Functions terminate when the handler returns.
  await Promise.allSettled(events.map((ev) => handleEvent(ev, token).catch((err) => {
    console.error('handleEvent failed:', err);
  })));

  return { statusCode: 200, body: 'OK' };
};

function verifySignature(body, signature, secret) {
  if (!signature) return false;
  const hash = crypto.createHmac('sha256', secret).update(body, 'utf8').digest('base64');
  try {
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(signature));
  } catch {
    return false;
  }
}

async function handleEvent(ev, token) {
  if (ev.type !== 'message') return;
  const msg = ev.message;
  const replyToken = ev.replyToken;

  if (msg.type === 'text') {
    await handleTextMessage(replyToken, msg.text, token);
  } else if (msg.type === 'image') {
    await handleImageMessage(replyToken, msg.id, token);
  } else if (msg.type === 'sticker') {
    await replyText(replyToken, token, ['そのスタンプいいね😊 今日どんな感じ？']);
  } else {
    await replyText(replyToken, token, ['受け取ったよ〜 なんか話そ？']);
  }
}

async function handleTextMessage(replyToken, text, token) {
  const trimmed = text.trim();

  // Explicit slash command
  if (trimmed.startsWith('/img ') || trimmed.startsWith('/画像 ')) {
    const prompt = trimmed.replace(/^\/(?:img|画像)\s+/, '');
    const imgUrl = buildImageUrl(prompt);
    await replyImage(replyToken, token, imgUrl, `「${prompt}」描いてみた〜！`);
    return;
  }

  const aiText = await chatWithPollinations([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: trimmed },
  ]);

  const { cleaned, imagePrompt } = extractImagePrompt(aiText);
  const messages = [];
  if (cleaned) messages.push({ type: 'text', text: truncate(cleaned, 4900) });
  if (imagePrompt) {
    const url = buildImageUrl(imagePrompt);
    messages.push({ type: 'image', originalContentUrl: url, previewImageUrl: url });
  }
  if (messages.length === 0) {
    messages.push({ type: 'text', text: 'うん、聞いてるよ。もうちょい教えて？' });
  }
  await replyMessages(replyToken, token, messages);
}

async function handleImageMessage(replyToken, messageId, token) {
  try {
    const { dataUrl } = await downloadLineImage(messageId, token);
    const aiText = await chatWithPollinations([
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'この画像見て、友だちにLINEで返事するみたいに自然に感想言って。何が写ってるか、思ったことを短めに。' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ]);
    await replyText(replyToken, token, [truncate(aiText, 4900)]);
  } catch (err) {
    console.error('image handling failed:', err);
    await replyText(replyToken, token, ['画像届いたよ〜！ありがと😊 今ちょっとうまく開けんかった…文字で教えて？']);
  }
}

async function downloadLineImage(messageId, token) {
  const res = await fetch(LINE_CONTENT_URL(messageId), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`LINE content fetch failed: ${res.status}`);
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const buf = Buffer.from(await res.arrayBuffer());
  const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
  return { dataUrl, contentType };
}

async function chatWithPollinations(messages) {
  const res = await fetch(POLLINATIONS_TEXT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai-large',
      messages,
      temperature: 0.8,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Pollinations error ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('');
  }
  return 'ごめん、ちょっと返事まとまらんかった…もう一回送って？';
}

function buildImageUrl(prompt) {
  const seed = Math.floor(Math.random() * 1_000_000);
  return `${POLLINATIONS_IMAGE}${encodeURIComponent(prompt)}?width=768&height=768&seed=${seed}&nologo=true`;
}

function extractImagePrompt(text) {
  const match = text.match(/\[\[IMG:\s*([^\]]+)\]\]/i);
  if (!match) return { cleaned: text.trim(), imagePrompt: null };
  const imagePrompt = match[1].trim();
  const cleaned = text.replace(match[0], '').trim();
  return { cleaned, imagePrompt };
}

function truncate(s, max) {
  if (!s) return '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

async function replyText(replyToken, token, texts) {
  const messages = texts.map((t) => ({ type: 'text', text: truncate(t, 4900) }));
  await replyMessages(replyToken, token, messages);
}

async function replyImage(replyToken, token, url, caption) {
  const messages = [];
  if (caption) messages.push({ type: 'text', text: caption });
  messages.push({ type: 'image', originalContentUrl: url, previewImageUrl: url });
  await replyMessages(replyToken, token, messages);
}

async function replyMessages(replyToken, token, messages) {
  if (!messages.length) return;
  const limited = messages.slice(0, 5);
  const res = await fetch(LINE_REPLY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ replyToken, messages: limited }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error(`LINE reply failed ${res.status}: ${body.slice(0, 300)}`);
  }
}
