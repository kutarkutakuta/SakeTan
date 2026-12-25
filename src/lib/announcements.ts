type Announcement = {
  id: string;
  publishedAt: string;
  updatedAt?: string;
  title: string;
  body: string;
  link?: { href: string; label: string };
};

export const announcements: readonly Announcement[] = [
  {
    id: "private-ledger-posts",
    publishedAt: "2026-12-25T21:49:00+09:00",
    updatedAt: "2026-12-25T22:02:00+09:00",
    title: "記帳を「内緒」にできるようになりました",
    body: "酒屋ページで「内緒」にチェックすると、記帳は自分だけに表示されます。お店に未登録の銘柄は、匿名で取扱一覧に追加されます。後から「内緒」にした場合も、その記帳による取扱銘柄の更新履歴は匿名になります。「行った」にチェックすると、銘柄を選ばなくても地図に足跡を残せます。どちらも「わたしの酒帳」の鉛筆マークから変更できます。",
    link: { href: "/my-ledger", label: "わたしの酒帳を見る" },
  },
  {
    id: "privacy-email-storage",
    publishedAt: "2026-12-24T00:47:38+09:00",
    title: "プライバシーポリシーを改定しました",
    body: "ログイン時に取得するメールアドレスの取り扱いを見直し、認証用データベースでのみ管理することを明記しました。",
    link: { href: "/privacy", label: "プライバシーポリシーを見る" },
  },
  {
    id: "personal-footprints",
    publishedAt: "2026-12-23T00:21:13+09:00",
    title: "酒帳を追加しました",
    body: "酒屋ページで立ち寄った足跡や購入・見かけた銘柄、コメントを記帳できます。記帳内容は「酒帳」で共有され、銘柄の確認情報は取扱情報にも反映されます。御朱印帳風の「わたしの酒帳」では、訪問した酒屋・都道府県・出会った銘柄・記帳回数を振り返れます。地図では訪問済みの酒屋を見分けたり、絞り込んだりできます。ログインなしでも記帳でき、ログインすると別の端末でも同じ酒帳を利用できます。",
    link: { href: "/my-ledger", label: "わたしの酒帳を見る" },
  },
  {
    id: "footprints",
    publishedAt: "2026-12-21T20:04:57+09:00",
    title: "閲覧ランキング「旬」を追加しました",
    body: "銘柄・酒屋の閲覧ランキングを「最近の急上昇」と「累計閲覧数」で確認できます。気になる銘柄を見つけたら、取扱店舗の一覧や地図からお店を探せます。",
    link: { href: "/shun", label: "旬を見る" },
  },
  {
    id: "site-design-renewal",
    publishedAt: "2026-12-21T00:00:00+09:00",
    title: "サイトのデザインを見直しました",
    body: "酒屋・酒蔵・銘柄の詳細ページを和紙調のデザインで統一し、店舗情報や取扱銘柄・取扱店舗を確認しやすくしました。一覧やコメント、スマートフォンでのボタン配置も見直しました。",
    link: { href: "/shops", label: "酒屋一覧を見る" },
  },
  {
    id: "information-submissions",
    publishedAt: "2026-12-16T00:00:00+09:00",
    title: "酒屋・酒蔵の情報提供を受け付けています",
    body: "取扱銘柄や特約店の情報、掲載内容の訂正・掲載停止のご相談を、InstagramのDMで受け付けています。",
    link: { href: "/help#contribute", label: "情報提供のご案内" },
  },
  {
    id: "history-by-date",
    publishedAt: "2026-12-15T00:00:00+09:00",
    title: "更新履歴を日付ごとに見られるようになりました",
    body: "更新履歴を日付ごとにまとめました。気になる項目を開くと変更内容を確認でき、酒屋・酒蔵・銘柄の名前から各ページへ移動できます。",
    link: { href: "/history", label: "更新履歴を見る" },
  },
  {
    id: "directory-sorting",
    publishedAt: "2026-12-15T00:00:00+09:00",
    title: "銘柄・酒蔵を人気順で探しやすくしました",
    body: "銘柄一覧では「人気順」、酒蔵一覧では「人気銘柄順」で表示できます。銘柄の順位が同じ場合やランク外の場合は、取扱店舗数が多い順に並びます。パソコンの一覧では、ページ番号から離れたページにも移動しやすくしました。",
    link: { href: "/breweries", label: "酒蔵一覧を見る" },
  },
  {
    id: "account-deletion",
    publishedAt: "2026-12-15T00:00:00+09:00",
    title: "アカウントを自分で削除できるようになりました",
    body: "アカウント画面から削除できます。公開済みのコメントは、削除するか匿名で残すかを選べます。",
  },
  {
    id: "instagram-brand-discovery",
    publishedAt: "2026-12-14T00:00:00+09:00",
    title: "酒屋のInstagram投稿から銘柄を探せます",
    body: "対応するInstagramアカウントが登録されている酒屋では、「取扱銘柄の編集」から公開投稿に登場する銘柄の候補を確認し、該当の投稿を開けます。",
  },
  {
    id: "shop-brewery-links",
    publishedAt: "2026-12-10T00:00:00+09:00",
    title: "酒屋・酒蔵の公式サイトやSNSを開きやすくしました",
    body: "公式サイトやSNSの登録がある酒屋・酒蔵では、詳細ページなどのアイコンから各サイトに移動できます。通販サイトが登録されている酒屋では、通販へのリンクも表示します。",
    link: { href: "/shops", label: "酒屋一覧を見る" },
  },
];

export const latestAnnouncementTime = announcements.reduce(
  (latest, { publishedAt, updatedAt }) =>
    Math.max(latest, Date.parse(updatedAt ?? publishedAt)),
  0,
);
