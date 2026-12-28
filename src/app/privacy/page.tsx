import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "プライバシーポリシー",
  description: "さけのありかにおける利用者情報の取り扱いについて説明します。",
};

export default function PrivacyPage() {
  return (
    <main id="main" className="page info-page policy-page">
      <section className="info-hero" aria-labelledby="privacy-title">
        <h1 id="privacy-title">プライバシーポリシー</h1>
        <p className="info-lead">
          「さけのありか」では、サービスの提供と改善に必要な範囲で利用者情報を取り扱います。
        </p>
        <p className="policy-date">
          制定日：<time dateTime="2026-09-20">2026年9月20日</time>
          {" ／ "}
          最終改定日：<time dateTime="2026-12-24">2026年12月24日</time>
        </p>
      </section>

      <div className="policy-sections">
        <section className="policy-section">
          <h2>1. 取得する情報</h2>
          <p>本サービスでは、次の情報を取得する場合があります。</p>
          <ul>
            <li>
              ログインに使うサービスから提供されるアカウント識別情報、メールアドレス、名前、プロフィール画像のURLなど
            </li>
            <li>
              表示名、店舗・酒蔵・銘柄の登録情報、取扱状況、コメント、変更理由、投稿・更新日時など、利用者が登録・投稿した情報
            </li>
            <li>
              「気になる」に登録した酒屋・銘柄、「行った」を付けた酒屋、それぞれの登録日時
            </li>
            <li>
              酒帳に記録した訪問日、訪問した酒屋、購入・確認した銘柄、任意のコメント
            </li>
            <li>
              ログインせずに取扱状況の登録やコメントなどを行ったときに発行される匿名セッションの識別情報
            </li>
            <li>
              Cookie、IPアドレス、ブラウザーや端末に関する情報、アクセス日時など、サービスの利用に伴う情報
            </li>
            <li>
              ブラウザーで利用を許可した場合の現在地。地図表示や近くの酒屋の検索に使います。アカウントのプロフィールには登録しません。
            </li>
            <li>
              InstagramのDMでお問い合わせや情報提供をいただいたときのアカウント名、メッセージ、添付資料など
            </li>
          </ul>
          <p>
            ログイン時に取得したメールアドレスは、Supabaseの認証用データベースにのみ保存し、ログインやログイン方法の連携に利用します。
          </p>
        </section>

        <section className="policy-section">
          <h2>2. 利用目的</h2>
          <ul>
            <li>
              地図、検索、取扱情報、投稿など本サービスの機能を提供するため
            </li>
            <li>本人確認、アカウント管理、ログイン方法の連携を行うため</li>
            <li>
              投稿や変更履歴を管理し、ログイン時に匿名で行った操作をアカウントに引き継ぐため
            </li>
            <li>障害の調査、不正利用の防止、サービスの改善を行うため</li>
            <li>
              銘柄・酒屋の閲覧数を集計し、「旬」のランキングを提供するため
            </li>
            <li>
              訪問した酒屋や買った銘柄を「わたしの酒帳」にまとめ、投稿されたコメントを「酒帳」で共有するため。
            </li>
            <li>
              情報提供、お問い合わせ、掲載内容の訂正・取り下げに対応するため
            </li>
          </ul>
        </section>

        <section className="policy-section">
          <h2>3. 公開される情報</h2>
          <p>
            店舗・酒蔵・銘柄の登録情報、取扱状況、コメント、表示名、更新日時、変更内容や変更理由は公開される場合があります。サイト内の利用者識別子やプロフィール画像のURLが公開データに含まれる場合があります。ログイン用のメールアドレスや認証トークンは公開しません。
          </p>
          <p>
            ログイン前に公開した記帳は「名無しの吞兵衛」と表示されます。ログインすると、このブラウザで引き継いだ過去の公開記帳にもアカウントの表示名とプロフィール画像が公開されます。投稿の管理や不正利用の防止に匿名セッションを使います。ログアウトやログイン方法の連携解除をしても、公開された投稿や履歴は残ります。
          </p>
          <p>
            酒屋・酒蔵のアイコンには、公開Instagramプロフィールの画像や、運営が指定した画像URLを使う場合があります。一般公開は運営の公開設定に従います。非公開にした画像も、運営は管理画面などで確認できます。
          </p>
          <p>
            「気になる」「行った」と購入銘柄のチェックは本人だけが閲覧できます。取扱一覧にない銘柄を検索してチェックすると、取扱情報が匿名で追加されます。新規銘柄の申請は通常の登録と同様に扱います。「内緒」にチェックせずに記帳したコメントは酒屋名・日付とともに公開されます。過去の記帳に含まれる足跡や銘柄は元の公開設定に従い、「内緒」の記帳や個人メモは本人だけが閲覧できます。
          </p>
        </section>

        <section className="policy-section">
          <h2>4. アカウントの削除</h2>
          <p>
            <Link href="/account">アカウント画面</Link>
            から削除できます。本サービスのログイン情報（メールアドレスを含む）とプロフィールを削除し、公開済みのコメントは、削除するか「匿名」で残すかを選べます。
          </p>
          <p>
            店舗・酒蔵・銘柄の登録情報、取扱情報、変更履歴は、削除したアカウントとの紐付けを外して残します。
          </p>
          <p>「気になる」「行った」の登録情報、酒帳の訪問履歴とメモはアカウントとともに削除されます。</p>
        </section>

        <section className="policy-section">
          <h2>5. 外部サービスの利用</h2>
          <ul>
            <li>
              <strong>Cloudflare・Supabase</strong>{" "}
              サイトの配信、認証、データの保存・検索に利用します。利用する機能に応じて、アクセス情報、アカウント情報、検索や投稿の内容などを処理します。{" "}
              <a href="https://www.cloudflare.com/privacypolicy/">
                Cloudflareの方針
              </a>
              {" ／ "}
              <a href="https://supabase.com/privacy">Supabaseの方針</a>
            </li>
            <li>
              <strong>Google Maps Platform</strong>{" "}
              地図の表示や店舗・住所の検索に利用します。地図の表示範囲、検索語句、位置情報などが機能に応じてGoogleに送信されます。{" "}
              <a href="https://policies.google.com/privacy?hl=ja">
                Googleの方針
              </a>
            </li>
            <li>
              <strong>Google・X・Facebook</strong>{" "}
              利用者が選んだサービスでログインや連携を行い、認証に必要な情報を受け取ります。{" "}
              <a href="https://policies.google.com/privacy?hl=ja">
                Googleの方針
              </a>
              {" ／ "}
              <a href="https://x.com/ja/privacy">Xの方針</a>
              {" ／ "}
              <a href="https://www.facebook.com/privacy/policy/">Metaの方針</a>
            </li>
            <li>
              <strong>Instagram</strong>{" "}
              店舗・酒蔵に登録されたInstagramのアカウント名を使い、公開プロフィール画像や、一部の酒屋の公開投稿をMetaのAPIで取得します。お問い合わせのDMはInstagram上で受け付けます。{" "}
              <a href="https://www.facebook.com/privacy/policy/">Metaの方針</a>
            </li>
          </ul>
          <p>
            店舗・酒蔵のアイコンなど外部の画像を表示する際は、画像の配信元にIPアドレスなどの通信情報が送信されます。外部サービスやリンク先による情報の取り扱いには、それぞれのプライバシーポリシーが適用されます。
          </p>
        </section>

        <section className="policy-section">
          <h2>6. 第三者への提供と委託</h2>
          <p>
            法令で認められる場合を除き、個人データを本人の同意なく第三者に提供しません。サービスの運営に必要な範囲で、配信、認証、データ保存などの業務を外部事業者に委託する場合があります。
          </p>
        </section>

        <section className="policy-section">
          <h2>7. Cookieなどの利用</h2>
          <p>
            ログイン状態の維持、匿名操作の引き継ぎ、認証の安全確保などにCookieを利用します。地図の表示位置や拡大率はブラウザーのセッションストレージに記録します。お知らせの既読状態は、ご利用中のブラウザーに保存します。Cookieやブラウザーの保存機能を制限すると、一部の機能を利用できない場合があります。
          </p>
          <p>
            閲覧数の重複を防ぐため、ブラウザーにランダムな識別子を保存します。ブラウザーの保存機能が使えない場合は、ログイン中のアカウントの識別子、またはIPアドレスとブラウザー情報を用います。重複判定にはサーバーで生成したハッシュを1時間有効な情報として保存し、有効期限を過ぎた情報は次の集計時に削除します。日別・累計の閲覧数は集計値として保存し、ランキングに公開します。
          </p>
        </section>

        <section className="policy-section">
          <h2>8. 情報の管理</h2>
          <p>
            取得した情報への不正アクセス、漏えい、改ざんなどを防ぐため、合理的な安全管理措置を講じます。情報は、利用目的、法令、サービス運営上の必要性に応じた期間保持します。
          </p>
        </section>

        <section className="policy-section">
          <h2>9. お問い合わせ</h2>
          <p>
            個人情報の取り扱いに関するお問い合わせや、保有個人データの開示・訂正・利用停止などのご請求は、
            <Link href="/help#contact">お問い合わせ窓口</Link>
            からInstagramのDMでご連絡ください。ご請求の際は、ご本人または代理人であることを確認し、法令に従って対応します。
          </p>
        </section>

        <section className="policy-section">
          <h2>10. ポリシーの変更</h2>
          <p>
            サービス内容や法令の変更に応じて、本ポリシーを改定することがあります。重要な変更がある場合は、サービス上で分かりやすくお知らせします。
          </p>
        </section>
      </div>
    </main>
  );
}
