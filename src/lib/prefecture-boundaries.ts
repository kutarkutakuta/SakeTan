type Ring = number[];
export type PrefectureBoundary = [name: string, polygons: Ring[][]];

// Rings store alternating longitude and latitude deltas in 1/100000 degrees.
function insideRing(ring: Ring, x: number, y: number) {
  let inside = false;
  let previousX = ring[0];
  let previousY = ring[1];
  for (let i = 2; i < ring.length; i += 2) {
    const nextX = previousX + ring[i];
    const nextY = previousY + ring[i + 1];
    if (
      previousY > y !== nextY > y &&
      x <
        previousX +
          ((nextX - previousX) * (y - previousY)) / (nextY - previousY)
    )
      inside = !inside;
    previousX = nextX;
    previousY = nextY;
  }
  return inside;
}

export function prefectureAt(
  boundaries: readonly PrefectureBoundary[],
  latitude: number,
  longitude: number,
) {
  const x = longitude * 100000;
  const y = latitude * 100000;
  let result: string | null = null;
  for (const [name, polygons] of boundaries) {
    if (
      polygons.some(
        ([outer, ...holes]) =>
          insideRing(outer, x, y) &&
          !holes.some((hole) => insideRing(hole, x, y)),
      )
    ) {
      if (result !== null) return null;
      result = name;
    }
  }
  return result;
}
