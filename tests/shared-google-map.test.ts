import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attachSharedGoogleMap,
  type GoogleMapLibraries,
} from "../src/lib/shared-google-map";

class Host {
  append(canvas: Canvas) {
    canvas.parentElement = this;
  }
}

class Canvas {
  parentElement: Host | null = null;
  className = "";
  remove() {
    this.parentElement = null;
  }
}

test("position picker and main map can reuse the released Google Maps instance", (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => new Canvas() },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });
  let created = 0;
  const cameras: { center: google.maps.LatLngLiteral; zoom: number }[] = [];
  const libraries = {
    maps: {
      Map: class {
        constructor() {
          created++;
        }
        moveCamera(camera: {
          center: google.maps.LatLngLiteral;
          zoom: number;
        }) {
          cameras.push(camera);
        }
      },
    },
  } as unknown as GoogleMapLibraries;
  const mapHost = new Host() as unknown as HTMLDivElement;
  const editorHost = new Host() as unknown as HTMLDivElement;
  const mapCamera = { center: { lat: 35, lng: 139 }, zoom: 10 };
  const editCamera = { center: { lat: 36, lng: 140 }, zoom: 17 };
  const main = attachSharedGoogleMap(mapHost, libraries, mapCamera);
  assert.equal(created, 1);
  main.release();
  const editor = attachSharedGoogleMap(editorHost, libraries, editCamera);
  assert.equal(editor.instance, main.instance);
  assert.equal(created, 1);
  assert.deepEqual(cameras, [editCamera]);
  main.release();
  assert.equal(editor.canvas.parentElement, editorHost);
  const simultaneous = attachSharedGoogleMap(mapHost, libraries, mapCamera);
  assert.notEqual(simultaneous.instance, editor.instance);
  assert.equal(editor.canvas.parentElement, editorHost);
  simultaneous.release();
  editor.release();
  const returned = attachSharedGoogleMap(mapHost, libraries, mapCamera);
  assert.equal(returned.instance, main.instance);
  assert.deepEqual(cameras, [editCamera, mapCamera]);
  returned.release();
});
