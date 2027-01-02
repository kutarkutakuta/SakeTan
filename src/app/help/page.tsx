import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BrandIllustration } from "@/components/brand-illustration";
import { HelpAccountLink } from "@/components/help-account-link";
import { publishedDirectoryStats } from "@/lib/static-details";
import { FootprintIcon } from "@/components/footprint-icon";
import { CheckSquare } from "lucide-react";
import { BookmarkIcon } from "@/components/bookmark-icon";
import {
  ArrowDown,
  ArrowRight,
  CircleAlert,
  Database,
  ExternalLink,
  HeartHandshake,
  Instagram,
  LogIn,
  UserRound,
} from "lucide-react";

const sectionLinks = [
  ["important-title", "はじめに"],
  ["marker-colors-title", "地図のマーカー"],
  ["brand-ranking-title", "銘柄の色と並び順"],
  ["usage-title", "ログインと使い方"],
  ["ledger-guide-title", "酒帳の使い方"],
  ["contribute", "酒屋・酒蔵の皆さまへ"],
  ["contact", "お問い合わせ"],
] as const;

function numberedSectionLabel(id: (typeof sectionLinks)[number][0]) {
  const index = sectionLinks.findIndex(([sectionId]) => sectionId === id);
  return `${index + 1}. ${sectionLinks[index][1]}`;
}

export const metadata: Metadata = {
  alternates: { canonical: "/help" },
  title: "このサイトについて",
  description:
    "さけのありかの使い方と、酒屋・酒蔵からの情報提供、掲載内容の訂正・掲載停止をご案内します。",
};

export default function HelpPage() {
  const stats = publishedDirectoryStats();
  return (
    <main id="main" className="page info-page">
      <section className="info-hero" aria-labelledby="help-title">
        <div className="info-hero-copy">
          <h1 id="help-title">さけのありかについて</h1>
          <p className="info-lead">
            「
            <span className="logo-title" style={{ fontSize: "20px" }}>
              さけのありか
            </span>
            」
            は、みんなで作る酒屋マップです。飲みたい日本酒の取扱店舗や近くの酒屋を探せます。訪れた酒屋や購入した日本酒は「酒帳」に記録できます。
          </p>
          {stats && (
            <p className="help-directory-stats">
              <span>酒屋 {stats.shops.toLocaleString("ja-JP")}軒</span>
              <span>銘柄 {stats.brands.toLocaleString("ja-JP")}件</span>
              <span>酒蔵 {stats.breweries.toLocaleString("ja-JP")}蔵</span>
              <small>（{stats.month}現在）</small>
            </p>
          )}
        </div>
        <BrandIllustration />
      </section>

      <nav className="help-section-links" aria-label="ページ内メニュー">
        {sectionLinks.map(([id]) => (
          <a key={id} href={`#${id}`}>
            {numberedSectionLabel(id)}
            <ArrowDown size={16} aria-hidden="true" />
          </a>
        ))}
      </nav>

      <section className="info-section" aria-labelledby="important-title">
        <h2 id="important-title">
          {numberedSectionLabel("important-title")}
        </h2>
        <div className="help-callout-grid">
          <article className="help-callout help-callout-community">
            <div className="help-callout-heading">
              <HeartHandshake size={22} aria-hidden="true" />
              <h3>見つけた情報を、次の人へ</h3>
            </div>
            <p>
              「
              <span className="logo-title" style={{ fontSize: "18px" }}>
                さけのありか
              </span>
              」は、
              みなさんの投稿で成り立っています。探していたお酒や酒屋を見つけて「役に立った」と思ったら、店頭で見かけた銘柄や変わっていた取扱情報を、ぜひ積極的に更新してください。ひとつひとつの更新が、次に探す人の助けになります。
            </p>
          </article>

          <article className="help-callout">
            <div className="help-callout-heading">
              <Database size={22} aria-hidden="true" />
              <h3>銘柄マスタは「さけのわ」由来です</h3>
            </div>
            <p>
              銘柄・酒蔵の基本データは、
              <a
                href="https://sakenowa.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                さけのわデータ
                <ExternalLink size={15} aria-hidden="true" />
              </a>
              を取り込んでいます。見つからない銘柄は酒蔵名と一緒に登録を申請でき、申請中のまま取扱店舗へ追加できます。申請内容は運営が確認します。
            </p>
          </article>

          <article className="help-callout help-callout-warning">
            <div className="help-callout-heading">
              <CircleAlert size={22} aria-hidden="true" />
              <h3>取扱いや在庫を保証する情報ではありません</h3>
            </div>
            <p>
              酒屋の取扱情報は、利用者の発見や投稿をもとに蓄積しています。誰でも取扱銘柄を登録・変更できるため、現在の取扱いや在庫を保証するものではありません。
            </p>
            <p>
              <strong>
                特に入手困難な人気銘柄（十四代、新政、而今、花陽浴、ソガペールなど）は、購入条件があったり、店頭販売されていない場合があります。
              </strong>
              掲載されていても購入できるとは限らないため、ご注意ください。
            </p>
          </article>
        </div>
      </section>

      <section className="info-section" aria-labelledby="marker-colors-title">
        <h2 id="marker-colors-title">
          {numberedSectionLabel("marker-colors-title")}
        </h2>
        <p className="info-section-intro">
          地図上の店マークと店名の右上にある銘柄数バッジは、登録済みの取扱銘柄数に応じて以下の色で表示します。0件は取扱情報が未登録のためグレーで表示します。
        </p>
        <ul className="marker-color-legend">
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-0"
              aria-hidden="true"
            />
            <span>
              <strong>0件</strong>
              <small>取扱情報が未登録</small>
            </span>
          </li>
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-1"
              aria-hidden="true"
            />
            <span>
              <strong>1〜19件</strong>
              <small>少なめ</small>
            </span>
          </li>
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-2"
              aria-hidden="true"
            />
            <span>
              <strong>20〜49件</strong>
              <small>やや多め</small>
            </span>
          </li>
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-3"
              aria-hidden="true"
            />
            <span>
              <strong>50〜99件</strong>
              <small>中程度</small>
            </span>
          </li>
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-4"
              aria-hidden="true"
            />
            <span>
              <strong>100〜199件</strong>
              <small>多め</small>
            </span>
          </li>
          <li>
            <span
              className="marker-color-swatch marker-color-swatch-5"
              aria-hidden="true"
            />
            <span>
              <strong>200件以上</strong>
              <small>とても多い</small>
            </span>
          </li>
        </ul>
      </section>

      <section className="info-section" aria-labelledby="brand-ranking-title">
        <h2 id="brand-ranking-title">
          {numberedSectionLabel("brand-ranking-title")}
        </h2>
        <p className="info-section-intro">
          マップの酒屋一覧では、さけのわのランキングに応じて銘柄タグの色が変わります。
        </p>
        <ul className="brand-ranking-legend">
          <li>
            <span className="brand-ranking-tag" data-ranking="national-top">
              金
            </span>
            <span>全国ランキング20位以内</span>
          </li>
          <li>
            <span className="brand-ranking-tag" data-ranking="national">
              銀
            </span>
            <span>全国ランキング21位以下</span>
          </li>
          <li>
            <span className="brand-ranking-tag" data-ranking="regional-top">
              銅
            </span>
            <span>地域ランキング5位以内</span>
          </li>
          <li>
            <span className="brand-ranking-tag" data-ranking="unranked">
              通常
            </span>
            <span>地域ランキング6位以下・ランキング情報のない銘柄</span>
          </li>
        </ul>
        <p className="info-section-intro">
          全国と地域の両方に順位がある場合は、全国順位を優先します。酒屋ページと銘柄一覧の順位タグも、金・銀・銅の配色は共通です。
        </p>
        <p className="info-section-intro">
          マップの酒屋一覧と「人気順」での表示では、全国ランク入りの銘柄を順位順に、続いて地域5位以内の銘柄を地域順位順に並べます。その他の銘柄は名前の読み順です。
        </p>
      </section>

      <section className="info-section" aria-labelledby="usage-title">
        <h2 id="usage-title">
          {numberedSectionLabel("usage-title")}
        </h2>
        <p className="info-section-intro">
          探す・見る・取扱情報の更新や酒帳への記帳は、ログインせず利用できます。ログインすると酒帳を別の端末でも利用できます。
        </p>

        <div className="help-access-grid">
          <article className="help-access-card">
            <div className="help-access-heading">
              <LogIn size={22} aria-hidden="true" />
              <h3>ログインなしでできること</h3>
            </div>
            <ul>
              <li>
                <strong>酒屋・銘柄を探す</strong>
                <span>名前や現在地から、近くの酒屋や取扱銘柄を探せます。</span>
              </li>
              <li>
                <strong>取扱情報を見る・更新する</strong>
                <span>酒屋の取扱銘柄を確認し、取扱状況を更新できます。</span>
              </li>
              <li>
                <strong>酒帳に記帳する</strong>
                <span>
                  訪れた酒屋や買った銘柄を記録したり、コメントを投稿したりできます。
                </span>
              </li>
              <li>
                <strong>新しい銘柄の登録を申請する</strong>
                <span>一覧にない銘柄は、酒蔵名を添えて申請できます。</span>
              </li>
            </ul>
          </article>

          <article className="help-access-card help-access-card-account">
            <div className="help-access-heading">
              <UserRound size={22} aria-hidden="true" />
              <h3>ログインしてできること</h3>
            </div>
            <ul>
              <li>
                <strong>酒屋情報を登録・編集する</strong>
                <span>新しい酒屋の追加や、掲載情報の修正ができます。</span>
              </li>
              <li>
                <strong>表示名で記帳する</strong>
                <span>自分の表示名とプロフィール画像で記帳できます。</span>
              </li>
              <li>
                <strong>別の端末でも酒帳を使う</strong>
                <span>
                  同じアカウントでログインすれば、別の端末でも同じ酒帳を使えます。
                  ログイン前の記帳も引き継げます。
                </span>
              </li>
            </ul>
            <div className="help-account-actions">
              <HelpAccountLink />
            </div>
          </article>
        </div>
      </section>

      <section className="info-section" aria-labelledby="ledger-guide-title">
        <h2 id="ledger-guide-title">
          {numberedSectionLabel("ledger-guide-title")}
        </h2>
        <div className="policy-section help-ledger-guide">
          <p>
            酒屋ページで残した足跡や買った銘柄は
            <Link href="/my-ledger">「わたしの酒帳」</Link>で振り返れます。
            購入した銘柄を選んで画面下の「記帳」を押すと、コメントなしでも酒帳に公開できます。「内緒」にチェックすると、銘柄とコメントは自分だけに表示されます。
          </p>
          <ul>
            <li>
              <BookmarkIcon size={18} />
              <span>
                酒屋や銘柄のしおりを押すと、「わたしの酒帳」の
                <Link href="/my-ledger?interest=shop">「気になる」</Link>
                から一覧や地図で見返せます。
              </span>
            </li>
            <li>
              <FootprintIcon size={18} aria-hidden="true" />
              <span>
                酒屋の「<strong>行った</strong>」を押すと、記帳せずに自分の地図に足跡を残せます。
              </span>
            </li>
            <li>
              <CheckSquare size={18} aria-hidden="true" />
              <span>
                「買ったことがある」では、チェックした銘柄が自分の酒帳にだけ保存されます。通販で買った銘柄も記録できます。
              </span>
            </li>
          </ul>
        </div>
      </section>

      <section
        id="contribute"
        className="info-section"
        aria-labelledby="contribute-title"
      >
        <h2 id="contribute-title">
          {numberedSectionLabel("contribute")}
        </h2>
        <p className="info-section-intro">
          さけのありかでは、情報提供を歓迎しております。お寄せいただいた情報は、内容を確認のうえ掲載に反映します。
        </p>
        <div className="policy-sections help-contribute-sections">
          <section className="card policy-section">
            <h3>お寄せいただきたい情報</h3>
            <ul>
              <li>
                <strong>取扱銘柄・代表銘柄</strong>{" "}
                店舗ごとの取扱銘柄や酒蔵の代表銘柄
              </li>
              <li>
                <strong>特約店・正規取扱店舗</strong>{" "}
                店名・支店名・所在地や、公式の取扱店舗一覧
              </li>
              <li>
                <strong>店舗・酒蔵の情報</strong>{" "}
                公式サイト・通販サイト・SNSのURL
              </li>
              <li>
                <strong>掲載用のロゴ画像</strong> 掲載可能な画像のURL
              </li>
            </ul>
            <p>
              ページのURLやPDFの共有リンク、写真・スクリーンショットをDMでお送りください。
            </p>
          </section>
          <section
            id="listing-corrections"
            className="card policy-section"
            aria-labelledby="listing-corrections-title"
          >
            <h3 id="listing-corrections-title">掲載内容の訂正・掲載停止</h3>
            <p>
              店舗・酒蔵ページの掲載停止や、画像・リンクなど一部の取り下げも受け付けています。
              該当ページのURLとご希望の対応をお知らせください。
              掲載停止のご依頼では、店舗・酒蔵とのご関係を確認のうえ対応します。
            </p>
          </section>
          <div className="help-contribute-photo">
            <Image src="/help-sake-shelf.webp" alt="" fill unoptimized />
          </div>
        </div>
      </section>

      <section
        id="contact"
        className="info-section"
        aria-labelledby="contact-title"
      >
        <h2 id="contact-title">
          {numberedSectionLabel("contact")}
        </h2>
        <p className="info-section-intro">
          ご意見・ご要望、不具合のご報告、取材や記事掲載のご相談は、InstagramのDMでお寄せください。
          <br />
          酒屋・酒蔵の掲載情報については、該当ページのURLを添えていただけると助かります。
        </p>
        <div className="actions">
          <a
            className="button help-contact-dm"
            href="https://ig.me/m/sakenoarika"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Instagram size={18} aria-hidden="true" />
            InstagramでDMを送る
          </a>
          <a
            className="button help-contact-profile"
            href="https://www.instagram.com/sakenoarika/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Instagram size={18} aria-hidden="true" />
            Instagramを開く
          </a>
        </div>
      </section>
      <div className="privacy-link-row">
        <Link href="/privacy">
          プライバシーポリシー
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </main>
  );
}
