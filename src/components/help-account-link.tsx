"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { currentUser } from "@/lib/supabase/browser";

export function HelpAccountLink() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    void currentUser()
      .then((user) => {
        if (active) setSignedIn(Boolean(user && !user.is_anonymous));
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Link
      href={signedIn ? "/account" : "/login?next=/account"}
      className="button small ghost"
      prefetch={false}
    >
      {signedIn ? "アカウント" : "ログイン"}
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}
