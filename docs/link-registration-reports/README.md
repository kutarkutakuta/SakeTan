# 酒屋・酒蔵のリンク調査

## 酒屋

- [公式サイト・EC・SNSの登録結果](shop-links-after-gikyoya.md)
- [Instagramの初回確認](shop-instagram-initial-review.md)
- [Instagramの再確認](shop-instagram-recheck.md)

## 酒蔵

- [酒蔵リンクの登録手順と再開地点](../brewery-link-registration.md)

## スクリプト

リポジトリのルートで実行する。取得結果、DBからの照合用出力、承認済みの登録データはローカルの `tmp/` に置く。

- `node scripts/crawl-sakenomy-breweries.mjs` で酒蔵ページを取得する。取得済みHTMLは再利用する。
- `node --import tsx scripts/match-sakenomy-breweries.mjs` で保存済みHTMLと酒蔵マスターを照合する。事前にDBの照合用出力を `tmp/sakenomy-breweries/local.json` に用意する。
- `node scripts/check-sakenomy-websites.mjs` で照合した公式サイト候補を確認する。
- 酒蔵の登録は、確認済みデータを `tmp/sakenomy-breweries/<バッチ名>-approved.json` に用意し、`node --env-file=.env.local --import tsx scripts/register-followup-brewery-links.mjs <バッチ名>` を実行する。
- 酒屋の登録は、確認済みデータを `tmp/<バッチ名>-approved.json` に用意し、`node --env-file=.env.local --import tsx scripts/register-shop-link-batch.mjs <バッチ名>` を実行する。
