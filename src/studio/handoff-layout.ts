interface Station {
  x: number;
  y: number;
  side: number;
  h: number;
  w: number;
}

const rowsFor = (count: number) => count > 3 ? 3 : count > 1 ? 2 : 1;

/** Reserve enough space before measuring the canvas, independent of scrollbar state. */
export function minimumDiagramHeight(count: number, detailed: boolean) {
  const rows = rowsFor(count);
  return Math.max(172, 24 + rows * (detailed ? 68 : 56) + (rows - 1) * 34);
}

/** Keep fractional CSS pixels. This layout only positions children inside the given box. */
export function stations(names: string[], width: number, height: number, detailed: boolean) {
  const h = detailed ? height < 324 ? 68 : 72 : 56;
  const rows = rowsFor(names.length);
  const mid = width / 2;
  const w = Math.min(196, Math.floor(mid - 44));
  const top = h / 2 + 13, bottom = height - top;
  const at = new Map<string, Station>();
  const slot = (index: number, x: number, y: number, side = 0) => {
    at.set(names[index], { x, y, side, h, w: side ? w : Math.min(214, w + 42) });
  };
  if (!names.length) return at;
  slot(0, mid, rows === 2 ? top : height / 2);
  function pair(start: number, y: number) {
    if (names.length === start + 1) slot(start, mid, y);
    else {
      const offset = Math.min(mid - w / 2 - 20, w / 2 + 73);
      slot(start, mid - offset, y, -1);
      slot(start + 1, mid + offset, y, 1);
    }
  }
  if (rows === 3) pair(1, top);
  if (rows > 1) pair(rows === 3 ? 3 : 1, bottom);
  return at;
}
