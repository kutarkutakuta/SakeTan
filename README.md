# さけたん / SAKETAN

飲みたい酒から店を探せる。近くの店から酒を探せる。

日本酒銘柄と酒屋の長期的な取扱関係を、ユーザーの「見つけた」投稿から蓄積するWebアプリです。取扱関係（ShopBrand）と日付付き投稿（Sighting）を別々に保持します。機能仕様は `docs/mvp-spec.md` です。

## 構成

- Next.js 16 App Router / React 19 / TypeScript
- Supabase PostgreSQL、Supabase Auth の匿名認証・Google / X / Facebook OAuth、`@supabase/ssr`
- PostgRESTクライアントとSQL migration。ORMは追加していません。
- Google Maps JavaScript API / Advanced Markers / Places API (New)
- Noto Sans JP（ローカル配信）、生成り・白・墨色・朱のモバイルUI

取扱店舗一覧の現在地判定には「国土数値情報（行政区域データ）」（国土交通省）を加工した[都道府県境界](public/prefecture-boundaries-2026.json)を使用します。[国土交通省の原典](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html)から作られた[公開データの2026-08-04.1版](https://geo.maderaojen.me/en/)を、90mの許容値で簡略化し、座標を10万分の1度に丸めています。
- Node.js 22以上推奨（検証: Node.js 24）、npm

`/`、`/account`、`/brands`、`/edit`、`/help`、`/history`、`/login`、`/post`、`/privacy` は静的アセットとして配信します。店舗・銘柄・酒蔵の公開詳細も、ビルド時に個別のHTMLとして生成します。各HTMLは自己URLのcanonical、名前入りのtitle・description・OGP、名称・所在地・取扱情報の初期本文を持ち、Cloudflareのアセット優先配信でWorkerを呼ばずに表示します。画面の閲覧・検索・投稿はブラウザーからSupabaseへ直接接続し、DB側のRLSとRPCの権限チェックを適用します。新規登録直後でまだ静的HTMLがない詳細と個別編集は、軽量ルーターがcanonicalなしの `/detail-shell` を返し、ブラウザーでURLを解釈します。Next.jsのサーバー処理はOAuth等の `/auth/*` とInstagramの投稿取得に使います。

銘柄詳細にYahoo!ショッピングの商品カードを表示するには、[Yahoo!デベロッパーネットワークのアプリケーション管理](https://e.developer.yahoo.co.jp/dashboard/)でさけたんを登録し、発行された Client ID を `YAHOO_SHOPPING_CLIENT_ID` に設定します。開発では `.env.local`、本番では Cloudflare Worker の「Variables and Secrets」に設定します。[商品検索API v3の仕様](https://developer.yahoo.co.jp/webapi/shopping/v3/itemsearch.html)

成果計測を有効にするには、[NAINS AFFILIATE（旧バリューコマース）](https://www.valuecommerce.ne.jp/)にさけたんを登録し、Yahoo!ショッピングと提携します。自由テキスト広告を作成し、広告コードの `<a href="…">` から `https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=…&pid=…` のURLだけをコピーして `YAHOO_SHOPPING_AFFILIATE_URL` に設定します。アプリが `vc_url` の追加とURLエンコードを行います。成果計測用のリンクを表示しているときは、銘柄詳細に広告表示が出ます。[Yahoo!ショッピングのアフィリエイト連携手順](https://developer.yahoo.co.jp/webapi/shopping/affiliate.html)

Yahoo!ショッピングを商品欄の候補にするには `YAHOO_SHOPPING_PRODUCTS_ENABLED=true` を設定します。広告URLが未設定でも、Client IDがあれば通常の商品リンクを表示できます。

NAINS AFFILIATEで「さけのありか」を選び、**広告 → 対応機能別 → Webサービス** から「みんなの酒屋」「ふるさと納税『さとふる』」のうち利用する広告主とそれぞれ提携します。承認後、広告スペースがなければ作成し、Webサイト用の商品APIトークンを確認します。[商品APIの手順と広告表示ガイドライン](https://pub-docs.valuecommerce.ne.jp/docs/as-63-item-api/)

開発時は `.env.local` に共通の `NAINS_PRODUCT_API_TOKEN` を設定し、みんなの酒屋は `MINSAKA_PRODUCTS_ENABLED=true`、さとふるは `SATOFULL_PRODUCTS_ENABLED=true` で個別に有効にして開発サーバーを再起動します。本番では Cloudflare Worker の Variables and Secrets に同じ名前で設定し、トークンは Secret にします。広告主コードは設定済みです。クリック用リンクと表示計測用画像は商品APIから取得します。

銘柄詳細・酒蔵詳細・「旬」で、みんなの酒屋に該当商品があるときだけ、通常の商品欄の上に表示します。下段の通販サイトを切り替えても、みんなの酒屋の商品は上段に残ります。

楽天市場を使う場合は、`RAKUTEN_PRODUCTS_ENABLED=true`、`RAKUTEN_APPLICATION_ID`、`RAKUTEN_ACCESS_KEY`（本番では Secret）を同じ環境に設定します。成果計測には `RAKUTEN_AFFILIATE_ID` も設定します。[楽天市場商品検索APIの仕様](https://webservice.rakuten.co.jp/documentation/ichiba-item-search)

本番の商品欄は **管理設定 → 広告の表示設定** で切り替えます。初期値は非表示です。開発サーバー（`npm run dev`）では、対象モールの環境変数を設定すると表示します。本番のWorkerには対象モールの環境変数に加え、`NEXT_PUBLIC_SUPABASE_URL` と `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` を設定します。

複数のサービスを有効にしたときはYahoo!ショッピングを優先し、楽天市場は選択時に取得します。さとふるは商品と並行して検索し、返礼品がある場合に「ふるさと納税」へ切り替えられます。酒蔵詳細では商品が見つかった所属銘柄ごとに表示します。「旬」の商品欄には急上昇の銘柄から最初に最大6件を表示し、銘柄を指定して検索することもできます。

「みんなの酒屋」の画像広告は、公開酒帳の10件目の直後と、わたしの酒帳の下部（「今日の酒器」の直前）に1回ずつ表示します。通常の販売プログラムと提携後、NAINSの広告作成画面で728×90と320×100の画像バナーを選び、それぞれの広告タグ全体（`<a ...><img ...></a>`）を `MINSAKA_BANNER_728X90` と `MINSAKA_BANNER_320X100` に設定します。`.env.local` では値全体をシングルクォートで囲みます。スクリプト形式の場合は「JavaScript非対応サイト用広告タグ」を使ってください。商品APIのトークンや `MINSAKA_PRODUCTS_ENABLED` は不要です。未設定の場合と、本番で管理設定の「本番で商品カードを表示する」がオフの場合は非表示です。

開発サーバー（`npm run dev`）では、有効なバナー設定がない場合に限り、リンクや計測のない仮バナーで表示位置とサイズを確認できます。本番では仮バナーは表示しません。

「今日の酒器」は、わたしの酒帳の下部と公開酒帳の20件目の直後に1回ずつ表示します。Yahoo!ショッピングの日本酒用品カテゴリから、種類が偏らないように日替わりで最大6件を選びます。日付は日本時間で切り替わります。Yahoo!ショッピングの商品と同じ表示設定・アフィリエイト設定を使います。

取扱銘柄の編集で「Instagramから銘柄を探す」を使うには、MetaのBusiness Discoveryを利用できるプロアカウントを用意し、そのInstagramユーザーIDを `INSTAGRAM_BUSINESS_ACCOUNT_ID` に、対応するFacebook Loginのユーザーアクセストークンを `INSTAGRAM_BUSINESS_ACCESS_TOKEN` に設定します。開発では `.env.local`、本番ではCloudflare Workerの環境変数を使い、トークンはSecretにします。店舗のSNS欄に公開プロアカウントのプロフィールURLを登録すると、ログインしたユーザーが直近100件までを照合できます。

Cloudflare用のビルドは `npm run build:cloudflare` です。静的ページのHTMLとRSCを `.open-next/assets` へコピーし、`wrangler.jsonc` のアセット優先設定を使います。IDを含むURLへのリンクは通常のHTMLナビゲーションにし、Next.jsのRSC要求がWorkerを呼ばないようにします。軽量ルーターは `src/cloudflare-router.ts` にあり、`/auth/*` と `/api/instagram/recent-posts` でOpenNextを読み込みます。新しいDB操作を追加するときは、ブラウザーにサーバー用Secret keyを含めず、RLSとRPCで権限・入力・回数制限を確認してください。

ビルド前のサイトマップ生成は `NEXT_PUBLIC_SUPABASE_URL` と `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` で公開情報を取得します。`SUPABASE_SECRET_KEY` は不要です。Supabaseが `JWT issued at future` を返した場合は、同じ取得ページを1秒・2秒・4秒後に再試行します。解消しなければビルドを停止し、不完全なサイトマップで上書きしません。取込・更新用の管理スクリプトには引き続き `SUPABASE_SECRET_KEY` が必要です。

取扱銘柄の差分取得には `202612260001_shop_brand_build_manifest.sql` を適用し、[Cloudflare Workers の Build cache](https://developers.cloudflare.com/workers/ci-cd/builds/build-caching/) を有効にします。初回とキャッシュ消失時は全件取得します。次回からは店舗ごとの照合値を `.next/cache/saketan/shop-brands-v1.json` の内容と比較し、取扱情報が変わった店舗だけを再取得します。全銘柄が消えた店舗はキャッシュから除外します。照合値が一致しない場合は一度再試行し、再び不一致ならビルドを停止します。RPC未適用時は従来の全件取得で動作します。

店舗・銘柄・酒蔵・公開記帳の件数は毎回取得し、取扱情報と合わせて全ページを生成します。`.generated/public-details.json` に公開用のスナップショットを作り、`generateStaticParams` と `generateMetadata` が参照します。詳細ページは `dynamicParams = false`、`dynamic = "error"` とし、リクエスト時SSR・ISRを行いません。表示後は既存のブラウザー処理で最新データに更新します。新規登録や変更を検索エンジン向けHTMLにも反映するには再ビルド・デプロイが必要です。`npm run dev` では公開詳細URLを `/detail-shell` へ内部転送し、申請中・新規登録の情報も再ビルドなしでブラウザーから取得します。公開詳細の静的HTMLを確認する場合は `npm run build` と `npm start` を使ってください。Cloudflareビルド後は `npm run verify:static-seo` で全詳細HTMLを検証できます。アセット合計がWorkers Free上限の20,000ファイルを超える場合はビルドを停止し、有料化を自動的に要求しません。

## セットアップ

### 1. インストール

```bash
npm ci
```

### 2. 環境変数

`.env.example` を `.env.local` にコピーして設定します。既存ファイルは上書きせず編集してください。`.env.local` はGit対象外です。

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY=YOUR_SERVER_SECRET_KEY
DATABASE_URL=
NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3000
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=
NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=
```

| 変数                                   | 用途                                                                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase Project URL                                                                                                            |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key。旧 `anon` keyも同じ変数名で利用可能                                                                            |
| `SUPABASE_SECRET_KEY`                  | 取込・更新スクリプトと保存直後のInstagram画像取得用。旧 `service_role` keyも利用可能。サーバー専用                              |
| `DATABASE_URL`                         | 自動migration用。Supabase Connectの **Session pooler** 接続文字列。DBパスワードを含むため非公開。SQL Editorで適用する場合は不要 |
| `NEXT_PUBLIC_SITE_URL`                 | アプリの正規origin。末尾スラッシュなし                                                                                          |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`      | Maps JavaScript API・Places API (New)用の公開キー。Webサイト制限とAPI制限を設定                                                 |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`       | Advanced Markerを使うGoogle Map ID                                                                                              |

酒屋・酒蔵のInstagramリンク保存直後にプロフィール画像を取得するには、本番のCloudflare Workerに `SUPABASE_SECRET_KEY` をシークレットとして設定します。通常の登録・編集は利用者の認証とDB権限で処理します。本番WorkerのCron Triggerは10分ごとに最大10アカウントのプロフィール画像を更新し、期限切れ画像は間の5分の回にも最大10アカウント更新します。Workerの実行環境には `NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_SECRET_KEY`、`INSTAGRAM_BUSINESS_ACCOUNT_ID`、`INSTAGRAM_BUSINESS_ACCESS_TOKEN` が必要です。Meta APIの利用率70%またはレート制限で1時間休止します。

### 3. DB migration

空の開発用Supabaseプロジェクトに、**次のどちらか一方**で適用します。

**自動適用:** `DATABASE_URL` を設定し、次を実行します。SupabaseがPostgres.js向けに案内する `ssl: "require"` で暗号化し、トランザクション、適用履歴とハッシュ照合を使って同じmigrationの二重適用を防ぎます。サーバー証明書まで検証する運用では、Supabase Database SettingsからCA証明書を取得し `verify-full` 相当で接続してください。

```bash
npm run db:migrate
```

「旬」では銘柄・酒屋の詳細ページの閲覧後に `/api/footprints/view` へ記録を送信します。閲覧記録には本番Workerの `SUPABASE_SECRET_KEY` が必要です。日別・累計の集計と1時間の重複判定をDBの同一トランザクションで行います。ランキングは公開RPCで取得します。急上昇は直近30日（日本時間）の増加数に補正した伸び率を掛け、取扱店舗が少ない銘柄やそれらを扱う酒屋に最大25%の加点を行います。累計は閲覧数順、同数時は銘柄の取扱店舗数や最終閲覧日時で並べ、順位は連番にします。各ランキングは上位50件を10件ずつ表示し、10閲覧未満の閲覧数は画面で非表示にします。以前の `/footprints` は `/shun` にリダイレクトします。

「自分の酒帳」 (`/account#footprints`) はログイン済み利用者の訪問記録です。酒屋の取扱銘柄一覧で銘柄を選び、画面下の投稿バーから訪問記録またはコメントを酒帳に投稿できます。訪問記録とコメントは同じ投稿として保存し、銘柄確認には既存の目撃報告処理を用います。公開の酒帳は `/visits` です。

**手動適用:** Supabase Dashboard → SQL Editorで `supabase/migrations/` のSQLをファイル名順に一度ずつ実行します。手動適用は自動migrationの台帳に記録されないため、その後に同じmigrationを自動適用しないでください。

既存の `auth.users` を使用し、既存認証ユーザーのプロフィールもバックフィルします。

### 4. さけのわ新規銘柄の確認と登録

```bash
npm run review:sakenowa
npm run review:sakenowa -- --review=data/sakenowa/candidate-review/latest.json --apply=125739,125741
```

通常実行は最新APIとDBを読み取り専用で照合し、番号付きの `latest.md` と反映用の `latest.json` を `data/sakenowa/candidate-review/` に出力します。候補は全ソースの既存銘柄と名称・旧字体・別表記・登録済みの読みを照合し、所属先が未登録の酒蔵を表示します。さけのわの銘柄一覧APIには読みが含まれないため、必要に応じて資料で確認した別表記・読みを `docs/sakenowa-review-rules.json` の `brandAliases` と `breweryAliases` に、各さけのわIDをキーとして記録します。

反映コマンドの数値は例です。「登録する」と判断を受けた銘柄の**さけのわID**を指定し、判断に使ったJSONを渡します。反映直前に最新APIとDBを再照合し、必要な酒蔵と指定された銘柄だけを1トランザクションで追加します。既存マスターは上書きしません。候補データと異なるレコードが見つかった場合は反映を止めます。反映には `DATABASE_URL` が必要です。

「今回は見送り」は次回も候補に残します。「ずっと対象外」は `docs/sakenowa-review-rules.json` の `exclusions` に `{"sourceId": 銘柄ID, "name": "銘柄名", "brewery": {"sourceId": 酒蔵ID, "name": "酒蔵名", "prefecture": "都道府県"}}` の形で記録します。登録済み・対象外の判定は次回の候補抽出にも適用されます。

#### 既存マスターの差分確認

```bash
npm run report:sakenowa
```

さけのわAPIの地域・酒蔵・銘柄・総合ランキングを検証し、現在のDBと比較して `data/sakenowa/latest-import-report.md` に管理者向けの確認レポートを出力します。DBは読み取りだけで、マスタやランキングを更新しません。旧コマンド `npm run import:sakenowa` も同じ読み取り専用処理です。

- 酒蔵と銘柄について、新規候補、名称・所属酒蔵・都道府県・有効状態の変更候補、APIに掲載されなくなった候補を分けて表示します。
- `areaId` はレポート上の都道府県名へ解決します。空の名称は除外し、空・不明の `breweryId` は未登録として表示します。
- 候補は管理者が公式情報を確認し、管理画面から手動でメンテナンスします。
- APIから消えた酒蔵・銘柄も自動で無効化・削除しません。
- 総合ランキングはレポートに対象月と件数だけを参考表示し、DBへ書き込みません。
- 出力先は `--report=<path>` で変更できます。
- 画面表示時にさけのわAPIを呼びません。

DBなしで実APIの形式のみ確認する場合:

```bash
npm run report:sakenowa -- --dry-run
```

2026-09-11の検証では地域48件、名前のある酒蔵1,697件、銘柄3,291件。名前が空の酒蔵48件を除外しました。件数はAPIの更新で変わります。

[さけのわ公式仕様・利用条件](https://muro.sakenowa.com/sakenowa-data/)に従い、全画面の共通フッターに帰属表示とリンクを設置しています。

#### 酒屋一覧のランキング更新

```bash
npm run sync:sakenowa-rankings
npm run sync:sakenowa-rankings -- --apply
```

全国ランキング全件と、全国各地域の5位以内を使用します。地域は銘柄の産地で、酒屋の所在地には依存しません。全国順位と地域順位・スコアは別々に保存し、一覧は全国順位、地域順位、かな順で並びます。通常タグは生成りグレー、全国ランク入りは淡い朱色、地域上位は淡い杏色のオレンジで、背景の明るさを揃えています。両方に該当する場合は全国の色を優先します。

初回はAPIを取得し、以後は `data/sakenowa/ranking-audit/` の取得済みデータを再利用します。新しい月の更新時は `--refresh` を指定します。通常実行はDB読み取りのみで、`report.md` に照合結果を出力します。`--apply` はDB上の最新マスターを再確認し、ランキング情報だけをトランザクションで更新します。

外部ID・酒蔵ID・地域IDを照合します。同じ外部IDで名称だけが変わった銘柄も対象にし、明示的な統合先を追跡します。外部IDの重複、無効・未承認の銘柄、酒蔵・地域の不一致、対応先不明は要確認として除外します。マスターの名前・外部ID・有効状態は変更せず、名前一致の候補も自動採用しません。古いランキングと未解決のIDに残るランキングは解除します。

ユーザー確認済みの雪雀（902）・薩州正宗（1002）は、酒蔵の外部IDが一致しなくても対象にします。`scripts/sakenowa-ranking-confirmations.ts` にAPI銘柄ID、現在の銘柄UUID、API酒蔵ID、現在の酒蔵UUIDを固定し、有効・承認済み状態と産地の一致を引き続き確認します。酒蔵マスター自体は変更せず、確認済みの個別対応をレポートに記録します。

### 5. 日本酒物語の酒屋データ初回import

初回データ投入はHTML取得・解析・DB登録を分けて実行します。raw HTMLと中間JSONはGit対象外で、成功・失敗状態を県ごとに保存するため中断後も再開できます。

```bash
npm run import:sakeno-shops -- --fetch
npm run import:sakeno-shops -- --parse
npm run import:sakeno-shops -- --import
```

3段階を続けて実行する場合は `--all`、1県だけ検証する場合は `--prefecture=13` を付けます。成功済みも処理し直す明示的な再実行には `--force` を使います。取得間隔は最低1秒で、HTMLは最大3回まで再試行します。

解析結果と県別の件数・warningは `data/sakeno/parsed/` と `data/sakeno/reports/` に保存します。店舗詳細ページのIDを `source_id` とし、`UNIQUE(source, source_id)` によるupsertで二重登録を防ぎます。住所は解析時の識別・検証にだけ使用し、DBには保存しません。

日本酒物語に位置情報がないため、取り込み時の緯度・経度はNULLです。かなと座標が揃うまでは検索結果に表示せず、整備後に地図・検索へ掲載します。各店舗詳細には取得元ページへのリンクを表示します。

実装仕様は `docs/sakeno-shops-import.md` です。

### 6. 店舗公式サイトの商品一覧import

店舗公式サイトの商品一覧URLまたはPDFから銘柄を取得し、既存銘柄との照合結果を
一括登録できる管理者向けCLIです。通常のアプリ処理とは分離しています。

通常は次の自動処理を使います。複数ページを巡回し、完全一致または確認済み表記揺れ
だけを銘柄UUID単位で重複除去して登録します。登録できない銘柄は蔵名・候補・出典と
ともに `report.md` へ出力します。

    npm run import:shop-products -- --shop-id=<店舗UUID> --url=<一覧URLまたはPDF> --auto

手動確認が必要な場合は従来どおり段階実行できます。

    npm run import:shop-products -- --shop-id=<店舗UUID> --url=<商品一覧URL> --fetch
    npm run import:shop-products -- --shop-id=<店舗UUID> --url=<商品一覧URL> --parse
    # review.json で approved: true にした項目だけ登録
    npm run import:shop-products -- --shop-id=<店舗UUID> --url=<商品一覧URL> --import

静的HTML、PDF、同一ドメインのページ送りに対応し、`--max-pages` で最大200ページ
まで指定できます。未登録銘柄は
自動作成せず、ページから消えた銘柄も自動で取扱なしにしません。CSS構造が特殊な
サイトは --selector で商品名要素を指定できます。JavaScript描画や画像PDFは、
AI・ブラウザーで作成した共通抽出JSONを `--extracted` で渡せます。詳細は
docs/shop-product-import.md を参照してください。

### 7. Google Mapsと店舗位置

Google Cloudで課金を有効にし、**Maps JavaScript API** と **Places API (New)** を有効にします。OAuthログイン用のClient ID / SecretはMaps APIキーとして使用できません。

1. Maps JavaScript APIとPlaces API (New)だけを許可し、Webサイト（HTTPリファラー）で制限した公開キーを `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` に設定します。
2. Google Cloud ConsoleでMap IDを作成し、`NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` に設定します。ローカル確認だけなら未設定時にGoogleのデモMap IDを使います。

Googleから取得した店舗座標には取得日時と精度を保存します。登録済みの緯度・経度がある店舗は、Google座標の取得日時が古くなっても地図とエリア検索に表示します。料金、保存期間、表示条件は運用開始前にも最新のGoogle Maps Platform規約を確認してください。

### 8. 匿名操作とソーシャルログイン

1. Supabase AuthenticationでAnonymous Sign-Insを有効にします。画面上はログインを求めませんが、初回の取扱操作時に匿名ユーザーを自動作成し、DB権限と更新履歴の主体にします。
2. Authentication → ProvidersでGoogle、X、Facebookを有効化し、各サービスで発行したClient ID / Secretを設定します。Secretはアプリの環境変数には置きません。
3. 各サービス側のコールバックURLには `https://YOUR_PROJECT.supabase.co/auth/v1/callback` を登録します。
4. Supabase Authentication → URL ConfigurationのSite URLを `http://127.0.0.1:3000` とし、Redirect URLsに `http://127.0.0.1:3000/auth/callback` を追加します。
5. Authentication → Identity LinkingでManual Linkingを有効にします。これにより匿名操作の履歴を保持したまま、Google / X / Facebookアカウントへ引き継げます。

`localhost` を使う場合はアプリURL・環境変数・Supabase許可URLをすべて `localhost` に合わせてください。PKCE Cookieは別ホストへ引き継がれないため、`localhost` と `127.0.0.1` を混在させないでください。本番ではHTTPSの本番originを登録します。

[匿名認証](https://supabase.com/docs/guides/auth/auth-anonymous)、[Google](https://supabase.com/docs/guides/auth/social-login/auth-google)、[X](https://supabase.com/docs/guides/auth/social-login/auth-twitter)、[Facebook](https://supabase.com/docs/guides/auth/social-login/auth-facebook)、[Identity Linking](https://supabase.com/docs/guides/auth/auth-identity-linking)、[Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client)も参照してください。公開時はSupabaseの匿名ユーザー向けレート制限も設定してください。

### 9. 起動

```bash
npm run dev
```

[http://127.0.0.1:3000](http://127.0.0.1:3000) を開きます。環境変数変更後はサーバーを再起動してください。

Googleログインを確認するときは、Codexの内蔵ブラウザーやVS Codeがデバッグ用に起動したChromeではなく、通常のChromeまたはEdgeでこのURLを開いてください。Googleは埋め込みブラウザーとソフトウェア制御中のブラウザーからのOAuthログインを拒否する場合があります。

VS Codeでは「Next.js: デバッグしてブラウザーを開く（Googleログイン対応）」を選んでF5を押します。Next.jsの準備ができると、上記URLが通常の既定ブラウザーで自動的に開きます。ブラウザーにはVS Codeのデバッガーを接続しないため、Googleログインを利用できます。クライアント側は通常のブラウザーのDevToolsでデバッグできます。

```bash
npm run build
npm start
```

接続情報なしでもホーム地図と案内を表示できます。架空のマスタへのフォールバックや未認証の保存処理はありません。

## 画面

| 画面       | ルート                       | 主な動作                                                         |
| ---------- | ---------------------------- | ---------------------------------------------------------------- |
| ホーム地図 | `/`、`/?brand_id=...`        | 名前／かな検索、銘柄フィルタ、現在地、エリア再検索               |
| 酒屋詳細   | `/shops/[id]`                | 取扱あり／現在は取扱なしの銘柄、最近の投稿、編集・履歴導線       |
| 取扱編集   | `/post?shop_id=...`          | 既存銘柄の追加、取扱状況の変更、ログイン後の他店舗への一括コピー |
| 編集       | `/edit`、`/edit/[type]/[id]` | 酒屋の追加・編集。銘柄・酒蔵マスタは管理者のみ編集               |
| 更新履歴   | `/history?type=...&id=...`   | 差分、30件ごとのページ送り、管理者の復元                         |
| アカウント | `/login`、`/account`         | ログイン連携、プロフィール、自分の酒帳                           |

ホームの銘柄選択は取扱店フィルタです。酒屋詳細の銘柄名は `external_url` がある場合だけ、さけのわ銘柄ページへ直接外部リンクします。中間画面はありません。

ピンだけでは遷移せず、ピン → 地図下部のカード → 酒屋詳細の順です。位置情報が使えない場合は日本の広域表示。地図移動後は「このエリアを検索」で更新します。エリア検索は最大200店、候補は銘柄40件・酒屋200件・酒蔵40件。密集地域ではエリアを狭めてください。最近の投稿は最大50件です。

酒屋の登録・編集では、最初にPlaces API (New)で店舗を選び、座標・Place ID・店舗名・都道府県・市区町村を自動設定します。店舗名・かな・緯度・経度は必須、都道府県・市区町村は任意で、住所と公式サイトは保存しません。Googleマップのクリックまたはピンのドラッグでも位置を調整できます。店舗詳細から営業時間・電話番号などをGoogleマップで確認できます。

## DB・権限・仕様判断

主要テーブルは `users`、`breweries`、`brands`、`shops`、`shop_brands`、`sightings`、`change_histories`、`brand_applications` の8系統です。PostGISは不要です。

- 閲覧と取扱情報の追加・変更は画面上のログインなしで可能です。変更時にはSupabaseの匿名セッションを自動発行し、1時間単位の変更上限をDBで適用します。
- 管理者は店舗編集画面で「銘柄情報求む」を付け外しできます。店舗一覧には小さな旗アイコン、店舗詳細には旗アイコンと「銘柄情報求む」の文字で表示します。`shops.seeking_brand_info` の初期値は `false` で、銘柄の追加後も管理者が手動で解除します。
- `shop_brands.status` は `available`（取扱あり）、`unavailable`（現在は取扱なし）、`incorrect`（誤った取扱情報）の3値です。新しい取扱関係の追加ではSightingを作らず、両者を混同しません。
- ログイン済みユーザーは、1店舗の「取扱あり」を最大10店舗へ一括コピーできます。コピー先の既存情報、発見日、投稿は変更せず、追加分だけを履歴に記録します。
- 銘柄が見つからない場合は、銘柄名・酒蔵名・任意の理由で登録申請できます。申請中の銘柄は対象店舗へすぐ追加され、公開画面では「申請中」と表示されます。
- 銘柄の状態・登録日・取扱店舗は誰でも確認できます。管理者は同じ画面で申請を承認、既存銘柄へ統合、または却下できます。申請された酒蔵が未登録の場合は、既存酒蔵を選ぶか、名称・かな・都道府県・公式サイトを確認して新規登録してから承認します。
- ログイン済みユーザーは銘柄・酒蔵のかなを編集でき、更新履歴から変更前のかなへ戻せます。名称・紐付け・有効状態の編集とレコード全体の復元は管理者のみです。
- 公開ユーザー情報はID・表示名・画像URLで、roleの公開SELECTは許可しません。メールアドレスは認証用の `auth.users` で管理します。表示名はアカウント画面から変更でき、OAuthメタデータの再同期でも上書きしません。
- アカウント画面では、有効な取扱銘柄登録数・酒屋登録数・承認された銘柄申請数を本人だけに表示します。取扱銘柄登録数に応じた達成名と、同じ酒屋へ2件以上登録した場合の「ひいきの酒屋」上位3店も表示します。取扱状況の更新回数は集計しません。
- 取扱情報・投稿・編集はNext.js側とDBのRPC双方で認証を確認します。直接テーブル書き込みは許可しません。
- `post_sighting` は取扱関係のupsert・再有効化・MIN/MAX更新・投稿作成を1トランザクションで実行します。ユニーク制約と行ロックで競合を処理します。
- 投稿編集／削除は本人またはadminだけ。削除は `is_deleted=true`。変更後は残る投稿から最初／最後の発見日を再計算し、長期的な取扱関係は残します。
- `shop_brands` の3状態は誰でも変更でき、adminは履歴から復元できます。発見日は現在残っている投稿から再計算します。
- マスタの追加・編集・無効化は同一トランザクションで履歴を記録します。履歴の編集／削除はDBトリガーでも拒否します。
- admin復元は選択履歴の **変更後** の状態を適用し、新しい `restore` 履歴を追加します。出典・外部ID・作成者は変更しません。
- Googleメタデータからroleを採用しません。初期roleは必ず `user` です。
- import / seedはシステム処理のため、人間の編集者を割り当てずユーザー変更履歴に記録しません。

ソーシャルログイン後、必要なユーザーだけSQL Editorで管理者にできます。

```sql
update public.users u
set role = 'admin'
from auth.users a
where u.id = a.id and a.email = '管理者のメールアドレス';
```

確認済みの銘柄ページURLがある場合、DB管理者が正しい銘柄UUIDを指定して `brands.external_url` を設定できます。数値API IDから推測しないでください。

## 検証

```bash
npm test
npm run typecheck
npm run build
```

PGlite（実PostgreSQLエンジン）にSupabaseの認証スキーマ・ロールを最小再現し、同じmigrationとRPCで投稿原子性・日付集計・権限・検索・履歴不変性・復元を検証します。PGliteでは組込UUID生成を使うため、テスト時だけ `pgcrypto` 拡張宣言を除きます。

ホストされたSupabaseとGoogle OAuthへの実接続は別途必要です。初回接続後に次を確認してください。

1. migration → さけのわimportと日本酒物語importを2回 → Googleジオコーディングを実行して件数が重複しない。
2. ピン → カード → 酒屋詳細で取扱銘柄と投稿を確認できる。
3. ログイン画面を出さずに、既存銘柄の追加と3つの取扱状況の変更ができる。
4. 見つからない銘柄を申請すると申請中のまま店舗へ追加され、管理者が承認・統合・却下できる。
5. 匿名操作後にGoogle / X / Facebookを連携し、履歴を保ったまま表示名を変更できる。
6. 別ユーザーは他人の投稿を変更できない。
7. マスタ変更・管理者復元で新しい差分履歴が残る。

銘柄詳細、写真投稿、いいね、ランキング、EC等は実装対象外です。
