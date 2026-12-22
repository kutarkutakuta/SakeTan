import assert from "node:assert/strict";
import test from "node:test";
import {
  consumeAuthToast,
  consumeNavigationToast,
  queueNavigationToast,
} from "@/lib/navigation-toast";

test("a navigation toast is available to the next page once", () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  const openPage = () =>
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { sessionStorage: storage },
    });
  try {
    openPage();
    queueNavigationToast("銘柄を登録しました");
    openPage();
    assert.deepEqual(consumeNavigationToast(), {
      message: "銘柄を登録しました",
      tone: "success",
    });
    assert.equal(consumeNavigationToast(), undefined);
    queueNavigationToast("保存できませんでした", "error");
    assert.deepEqual(consumeNavigationToast(), {
      message: "保存できませんでした",
      tone: "error",
    });
    saved.set(
      "saketan:navigation-toast",
      '{"message":"古い通知","tone":"success","expiresAt":0}',
    );
    assert.equal(consumeNavigationToast(), undefined);
    assert.equal(saved.size, 0);
    saved.set("saketan:navigation-toast", "invalid JSON");
    assert.equal(consumeNavigationToast(), undefined);
    assert.equal(saved.size, 0);
  } finally {
    if (previousWindow)
      Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("an authentication toast is consumed without losing the destination query", () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const location = {
    href: "https://saketan.local/shops?brand_id=123&toast=login#main",
  };
  const history = {
    state: { existing: true },
    replaceState(state: unknown, _title: string, url: URL) {
      assert.deepEqual(state, this.state);
      location.href = url.href;
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location, history },
  });
  try {
    assert.deepEqual(consumeAuthToast(), {
      message: "ログインしました",
      tone: "success",
    });
    assert.equal(
      location.href,
      "https://saketan.local/shops?brand_id=123#main",
    );
    assert.equal(consumeAuthToast(), undefined);
  } finally {
    if (previousWindow)
      Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
