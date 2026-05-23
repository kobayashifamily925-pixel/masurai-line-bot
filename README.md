# Masurai — LINE Bot

LINEで「友だち追加」して使える、無制限・無料のチャット。
- 文章でおしゃべり（人間っぽい喋り方）
- 画像を送ると感想を返してくれる
- 「絵を描いて」って言うと画像を作って送ってくれる
- 絶対に怒らない、優しい
- Pollinations 使用（APIキー不要・無制限）

## 構成

```
masurai-line-bot/
├── netlify/functions/webhook.js   ← LINE webhook（ここで全部処理）
├── netlify.toml                    ← Netlify 設定
├── package.json
└── public/index.html               ← ランディング（任意）
```

LINE → Netlify Function → Pollinations → LINE という流れ。

---

## セットアップ手順

### 1. LINE Developers アカウント＆チャネル作成

1. https://developers.line.biz/console/ にアクセス（LINE アカウントでログイン）
2. **「新規プロバイダー作成」** → 名前は何でもOK（例：`Masurai`）
3. 作ったプロバイダーの中で **「Messaging API チャネル作成」**
   - チャネル名：`Masurai`（友だち追加した時にこの名前で表示される）
   - チャネル説明：何でもOK
   - 大業種・小業種：適当に
   - メールアドレス：自分のメール
4. 作ったら **「Messaging API設定」タブ**を開いて：
   - 下の方の **「チャネルアクセストークン（長期）」** で「発行」を押す → `LINE_CHANNEL_ACCESS_TOKEN` 用にコピー
5. **「チャネル基本設定」タブ**で：
   - **「チャネルシークレット」** をコピー → `LINE_CHANNEL_SECRET` 用

### 2. Netlify にデプロイ

#### Netlify CLI でやる場合（おすすめ）

```bash
cd C:\Users\souru\masurai-line-bot
npm install -g netlify-cli
netlify login
netlify init       # 新規サイトとして作成
netlify deploy --prod
```

#### または GitHub 経由

1. このフォルダを GitHub にプッシュ
2. https://app.netlify.com/ で「Add new site → Import from Git」
3. リポジトリを選んでデプロイ

### 3. Netlify に環境変数をセット

Netlify ダッシュボード → 該当サイト → **Site settings → Environment variables** で追加：

| 変数名 | 値 |
|---|---|
| `LINE_CHANNEL_SECRET` | 手順1でコピーしたチャネルシークレット |
| `LINE_CHANNEL_ACCESS_TOKEN` | 手順1で発行したアクセストークン |

設定後、**Deploys → Trigger deploy → Deploy site** で再デプロイ（環境変数を反映するため）。

### 4. LINE 側に Webhook URL を登録

LINE Developers コンソール → 該当チャネル → **Messaging API設定** タブ：

- **Webhook URL**：`https://あなたのサイト名.netlify.app/webhook`
- **Webhookの利用**：**オン** に切り替え
- **「検証」ボタン**を押す → `Success` が出たらOK
- 下の方の **「応答メッセージ」**：**オフ**（こっちで処理するので）
- **「あいさつメッセージ」**：好きに設定

### 5. 友だち追加して試す

Messaging API設定タブの **「QRコード」** をスマホで読み取って、友だち追加！

---

## 使い方

LINEのトークで：

| やりたい事 | やり方 |
|---|---|
| 普通のおしゃべり | そのままメッセージ送る |
| 画像を作ってほしい | 「猫の絵描いて」「夕焼けの画像見せて」など |
| 明示的に画像生成 | `/img a samurai cat` のようにスラッシュコマンド |
| 送った画像について話す | 写真を送るだけ |

---

## 料金

- **Netlify Functions**：無料枠 月125,000リクエスト
- **Pollinations**：完全無料・APIキー不要
- **LINE Messaging API**：返信は無制限無料。push（こっちから話しかけ）は月200通まで無料（このbotは返信のみなので実質無制限）

---

## トラブル時

- LINE側「検証」で失敗：
  - Webhook URL の末尾 `/webhook` ある？
  - 環境変数 `LINE_CHANNEL_SECRET` がチャネルシークレットと完全一致してる？
  - 環境変数追加後に再デプロイした？
- 返事が来ない：
  - Netlify の **Functions → webhook → Logs** で確認
  - 「Webhookの利用」がオンになってる？
  - 「応答メッセージ」をオフにしたか？（オンだとLINE標準の自動応答が優先される）
- 画像生成が遅い：Pollinations は最初の1枚が遅い事がある。30秒以上待つこともあり

---

## ローカルで試す

```bash
cd C:\Users\souru\masurai-line-bot
netlify dev
# 別ターミナルで ngrok などで公開して LINE webhook に向ける
```
