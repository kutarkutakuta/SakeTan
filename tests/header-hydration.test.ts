import assert from "node:assert/strict";
import test from "node:test";
import { Children, isValidElement } from "react";
import { Header } from "../src/components/header";

test("extension attribute tolerance is limited to the header itself", () => {
  const header = Header({ initialPostCount: 0 });
  assert.equal(header.props.suppressHydrationWarning, true);

  const children = Children.toArray(header.props.children).filter(
    isValidElement<{ suppressHydrationWarning?: boolean }>,
  );
  assert.ok(children.length > 0);
  for (const child of children) {
    assert.equal(child.props.suppressHydrationWarning, undefined);
  }
});
