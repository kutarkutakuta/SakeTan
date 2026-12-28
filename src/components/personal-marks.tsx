"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Bookmark } from "lucide-react";
import { errorMessage, fetchJson } from "@/lib/client";
import { supabase } from "@/lib/supabase/browser";
import { FootprintIcon } from "./footprint-icon";
import { useToast } from "./toast-provider";
import { useDataRevision } from "./use-data-revision";

type Kind = "shop" | "brand" | "visit";
type Marks = Record<Kind, ReadonlySet<string>>;
const empty: Marks = { shop: new Set(), brand: new Set(), visit: new Set() };
const syncKey = "saketan:personal-marks";
const Context = createContext<{
  marks: Marks;
  visitRevision: number;
  ready: boolean;
  hasSession: boolean;
  pending: ReadonlySet<string>;
  toggle: (kind: Kind, id: string) => void;
  load: () => void;
  failed: boolean;
  retry: () => void;
} | null>(null);

export function PersonalMarksProvider({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const load = useCallback(() => setEnabled(true), []);
  const [hasSession, setHasSession] = useState(false);
  const [marks, setMarks] = useState<Marks>(empty);
  const [visitRevision, setVisitRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(new Set<string>());
  const [reload, setReload] = useState(0);
  const owner = useRef<string | null>(null);
  const revision = useDataRevision();
  const retry = () => setReload((n) => n + 1);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const sync = (event: StorageEvent) => {
      if (event.key === syncKey) retry();
    };
    window.addEventListener("storage", sync);
    void (async () => {
      const db = await supabase();
      const session = await db?.auth.getSession();
      if (signal.aborted) return;
      if (session?.error) throw session.error;
      const user = session?.data.session?.user.id ?? null;
      setHasSession(Boolean(user));
      if (owner.current !== user) {
        owner.current = user;
        setMarks(empty);
        setReady(false);
      }
      if (db && user) {
        const { data, error } = await db
          .rpc("my_personal_marks")
          .abortSignal(signal);
        if (signal.aborted) return;
        if (error) throw error;
        setMarks({
          shop: new Set(data.shop),
          brand: new Set(data.brand),
          visit: new Set(data.visit),
        });
      } else setMarks(empty);
      setFailed(false);
      setReady(true);
    })().catch(() => {
      if (!signal.aborted) {
        setReady(false);
        setFailed(true);
      }
    });
    return () => {
      controller.abort();
      window.removeEventListener("storage", sync);
    };
  }, [enabled, revision, reload]);

  async function toggle(kind: Kind, id: string) {
    const key = kind + id;
    if (failed) {
      retry();
      showToast(
        "保存状態を再読み込みします。読み込み後にもう一度お試しください。",
        "error",
      );
      return;
    }
    if (!ready || pending.has(key) || (!owner.current && pending.size)) return;
    const checked = !marks[kind].has(id);
    const originalOwner = owner.current;
    setPending((current) => new Set(current).add(key));
    try {
      // Private toggles do not invalidate public shop metadata or the whole directory.
      await fetchJson(
        "/api/action",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            kind === "visit"
              ? { kind: "shop_mark", shop_id: id, brand_id: null, checked }
              : { kind: "interest", type: kind, id, checked },
          ),
        },
        "保存できませんでした",
      );
      if (originalOwner === owner.current) {
        if (kind === "visit") setVisitRevision((value) => value + 1);
        setMarks((current) => {
          const next = new Set(current[kind]);
          if (checked) next.add(id);
          else next.delete(id);
          return { ...current, [kind]: next };
        });
      }
      if (!originalOwner) retry();
      try {
        window.localStorage.setItem(syncKey, String(Date.now()));
      } catch {
        /* Other tabs will refresh on navigation. */
      }
    } catch (reason) {
      showToast(errorMessage(reason, "保存できませんでした"), "error");
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  }
  return (
    <Context.Provider
      value={{
        marks,
        visitRevision,
        ready,
        pending,
        toggle,
        load,
        hasSession,
        failed,
        retry,
      }}
    >
      {children}
    </Context.Provider>
  );
}

// The ledger only needs to refresh on a visit change, without fetching all marks.
export function useVisitRevision() {
  return useContext(Context)?.visitRevision ?? 0;
}

export function usePersonalMarks() {
  const state = useContext(Context);
  if (!state) throw new Error("PersonalMarksProvider is missing");
  const load = state.load;
  useEffect(() => load(), [load]);
  return state;
}

export function MarkButtons({
  type,
  id,
  name,
  detail = false,
}: {
  type: "shop" | "brand";
  id: string;
  name: string;
  detail?: boolean;
}) {
  const { marks, pending, ready, failed, toggle, hasSession } =
    usePersonalMarks();
  function button(kind: Kind) {
    const visit = kind === "visit";
    const label = visit ? "行った" : "気になる";
    const active = marks[kind].has(id);
    const busy = pending.has(kind + id);
    const title = failed ? "保存状態を再読み込み" : name + "：" + label;
    return (
      <button
        type="button"
        className={
          "personal-mark " +
          (visit ? "personal-visit" : "personal-interest") +
          (detail ? " button small ghost" : "")
        }
        title={title}
        aria-label={title}
        aria-pressed={busy ? !active : active}
        aria-busy={busy}
        disabled={
          (!ready && !failed) || busy || (!hasSession && pending.size > 0)
        }
        onClick={() => toggle(kind, id)}
      >
        {visit ? (
          <FootprintIcon size={19} />
        ) : (
          <Bookmark size={18} aria-hidden="true" />
        )}
        {detail && <span>{label}</span>}
      </button>
    );
  }
  return (
    <span className={"personal-buttons" + (detail ? " personal-detail" : "")}>
      {type === "shop" && button("visit")}
      {button(type)}
    </span>
  );
}
