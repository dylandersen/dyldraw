export type LayoutNode = {
  id: string;
  /** where it is now, which decides what's next to what */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LayoutEdge = { from: string; to: string };

export type LayoutDirection = "down" | "right";

type Item = {
  id: string | null;
  /** size and center across the flow */
  size: number;
  center: number;
  /** items in the layer before and after */
  before: Item[];
  after: Item[];
};

const BETWEEN_LAYERS = 90;
const BETWEEN_NODES = 50;
const BETWEEN_PARTS = 100;
/** what a line needs that passes by a layer */
const PASSING = 20;

const average = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Centers as close as possible to where items want to be, in the given order
 * and without overlapping. Neighbors that push each other move as one block
 * to the average of what they want.
 */
const spread = (items: Item[], wanted: number[]) => {
  const offsets: number[] = [];
  let offset = 0;
  items.forEach((item, index) => {
    if (index > 0) {
      offset += (items[index - 1].size + item.size) / 2 + BETWEEN_NODES;
    }
    offsets.push(offset);
  });
  const blocks: { sum: number; count: number }[] = [];
  items.forEach((_, index) => {
    let block = { sum: wanted[index] - offsets[index], count: 1 };
    for (
      let last = blocks[blocks.length - 1];
      last && last.sum / last.count > block.sum / block.count;
      last = blocks[blocks.length - 1]
    ) {
      block = { sum: last.sum + block.sum, count: last.count + block.count };
      blocks.pop();
    }
    blocks.push(block);
  });
  let index = 0;
  for (const { sum, count } of blocks) {
    for (let i = 0; i < count; i++, index++) {
      items[index].center = sum / count + offsets[index];
    }
  }
};

/** Leaves out the arrows that lead back, so that every other one goes on. */
const withoutLoops = (nodes: LayoutNode[], edges: LayoutEdge[]) => {
  const next = new Map<string, LayoutEdge[]>();
  const incoming = new Map<string, number>();
  for (const edge of edges) {
    next.set(edge.from, [...(next.get(edge.from) ?? []), edge]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const state = new Map<string, "open" | "done">();
  const kept: LayoutEdge[] = [];
  const visit = (start: string) => {
    // no recursion, a chain can be long
    const stack = [{ id: start, index: 0 }];
    state.set(start, "open");
    while (stack.length) {
      const top = stack[stack.length - 1];
      const edge = next.get(top.id)?.[top.index++];
      if (!edge) {
        state.set(top.id, "done");
        stack.pop();
      } else if (state.get(edge.to) !== "open") {
        kept.push(edge);
        if (!state.has(edge.to)) {
          state.set(edge.to, "open");
          stack.push({ id: edge.to, index: 0 });
        }
      }
    }
  };
  for (const node of nodes) {
    if (!incoming.get(node.id)) {
      visit(node.id);
    }
  }
  // in a circle, the first one is where people would start reading
  for (const node of [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!state.has(node.id)) {
      visit(node.id);
    }
  }
  return kept;
};

const getRanks = (nodes: LayoutNode[], edges: LayoutEdge[]) => {
  const ranks = new Map(nodes.map((node) => [node.id, 0]));
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const next = new Map<string, string[]>();
  for (const { from, to } of edges) {
    incoming.set(to, incoming.get(to)! + 1);
    next.set(from, [...(next.get(from) ?? []), to]);
  }
  const queue = nodes.filter((node) => !incoming.get(node.id));
  for (let i = 0; i < queue.length; i++) {
    const { id } = queue[i];
    for (const to of next.get(id) ?? []) {
      ranks.set(to, Math.max(ranks.get(to)!, ranks.get(id)! + 1));
      incoming.set(to, incoming.get(to)! - 1);
      if (!incoming.get(to)) {
        queue.push(nodes.find((node) => node.id === to)!);
      }
    }
  }
  return ranks;
};

const countCrossings = (layers: Item[][]) => {
  let count = 0;
  for (let i = 1; i < layers.length; i++) {
    const position = new Map(layers[i].map((item, index) => [item, index]));
    const ends = layers[i - 1].flatMap((item) =>
      item.after.map((to) => position.get(to)!).sort((a, b) => a - b),
    );
    for (let a = 0; a < ends.length; a++) {
      for (let b = a + 1; b < ends.length; b++) {
        if (ends[a] > ends[b]) {
          count++;
        }
      }
    }
  }
  return count;
};

/** Changes the order in the layers until few lines cross. */
const untangle = (layers: Item[][]) => {
  let best = layers.map((layer) => [...layer]);
  let fewest = countCrossings(layers);
  for (let round = 0; round < 12 && fewest > 0; round++) {
    const isDown = round % 2 === 0;
    const order = isDown ? layers : [...layers].reverse();
    order.forEach((layer, index) => {
      if (index === 0) {
        return;
      }
      const position = new Map(
        order[index - 1].map((item, place) => [item, place]),
      );
      const weights = new Map(
        layer.map((item, place) => {
          const linked = isDown ? item.before : item.after;
          return [
            item,
            linked.length
              ? average(linked.map((other) => position.get(other)!))
              : place,
          ];
        }),
      );
      layer.sort((a, b) => weights.get(a)! - weights.get(b)!);
    });
    const crossings = countCrossings(layers);
    if (crossings < fewest) {
      fewest = crossings;
      best = layers.map((layer) => [...layer]);
    }
  }
  return best;
};

const layOutPart = (
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  direction: LayoutDirection,
) => {
  const isDown = direction === "down";
  const across = (node: LayoutNode) =>
    isDown ? node.x + node.width / 2 : node.y + node.height / 2;
  const sorted = [...nodes].sort((a, b) => across(a) - across(b));
  const onward = withoutLoops(sorted, edges);
  const ranks = getRanks(sorted, onward);
  const layers: Item[][] = Array.from(
    { length: Math.max(...ranks.values()) + 1 },
    () => [],
  );
  const items = new Map<string, Item>();
  for (const node of sorted) {
    const item: Item = {
      id: node.id,
      size: isDown ? node.width : node.height,
      center: across(node),
      before: [],
      after: [],
    };
    items.set(node.id, item);
    layers[ranks.get(node.id)!].push(item);
  }
  for (const { from, to } of onward) {
    let last = items.get(from)!;
    const end = items.get(to)!;
    for (let rank = ranks.get(from)! + 1; rank < ranks.get(to)!; rank++) {
      const passing: Item = {
        id: null,
        size: PASSING,
        center: end.center,
        before: [last],
        after: [],
      };
      last.after.push(passing);
      layers[rank].push(passing);
      last = passing;
    }
    last.after.push(end);
    end.before.push(last);
  }

  const ordered = untangle(layers);
  ordered[0].forEach((item, index) => (item.center = index * item.size));
  const settle = (layer: Item[], linked: (item: Item) => Item[]) =>
    spread(
      layer,
      layer.map((item) => {
        const others = linked(item);
        return others.length
          ? average(others.map((other) => other.center))
          : item.center;
      }),
    );
  for (let round = 0; round < 8; round++) {
    ordered.forEach((layer) => settle(layer, (item) => item.before));
    [...ordered].reverse().forEach((layer) => settle(layer, (i) => i.after));
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const placed = new Map<string, { x: number; y: number }>();
  let along = 0;
  for (const layer of ordered) {
    const members = layer.flatMap((item) =>
      item.id ? [{ item, node: byId.get(item.id)! }] : [],
    );
    const depth = Math.max(
      0,
      ...members.map(({ node }) => (isDown ? node.height : node.width)),
    );
    for (const { item, node } of members) {
      placed.set(
        node.id,
        isDown
          ? {
              x: item.center - node.width / 2,
              y: along + (depth - node.height) / 2,
            }
          : { x: along, y: item.center - node.height / 2 },
      );
    }
    along += depth + BETWEEN_LAYERS;
  }
  return placed;
};

const getParts = (nodes: LayoutNode[], edges: LayoutEdge[]) => {
  const part = new Map(nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    while (part.get(id) !== id) {
      part.set(id, part.get(part.get(id)!)!);
      id = part.get(id)!;
    }
    return id;
  };
  edges.forEach(({ from, to }) => part.set(find(from), find(to)));
  const groups = new Map<string, LayoutNode[]>();
  for (const node of nodes) {
    const root = find(node.id);
    groups.set(root, [...(groups.get(root) ?? []), node]);
  }
  return [...groups.values()];
};

/**
 * Where each node goes so that arrows lead in one direction and cross as
 * little as possible. It starts at the top left of where everything is now.
 */
export const layOut = (
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  direction: LayoutDirection,
) => {
  const ids = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  const known = edges.filter(({ from, to }) => {
    const key = `${from} ${to}`;
    const isNew = !seen.has(key);
    seen.add(key);
    return isNew && from !== to && ids.has(from) && ids.has(to);
  });
  const result = new Map<string, { x: number; y: number }>();
  if (!nodes.length) {
    return result;
  }
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const isDown = direction === "down";
  const start = (part: LayoutNode[]) =>
    Math.min(...part.map((node) => (isDown ? node.x : node.y)));
  let offset = 0;
  for (const part of getParts(nodes, known).sort(
    (a, b) => start(a) - start(b),
  )) {
    const members = new Set(part.map((node) => node.id));
    const placed = layOutPart(
      part,
      known.filter(({ from }) => members.has(from)),
      direction,
    );
    const spots = [...placed];
    const low = Math.min(
      ...spots.map(([, spot]) => (isDown ? spot.x : spot.y)),
    );
    let high = 0;
    for (const [id, spot] of spots) {
      const node = byId.get(id)!;
      const at = (isDown ? spot.x : spot.y) - low + offset;
      result.set(
        id,
        isDown
          ? { x: left + at, y: top + spot.y }
          : { x: left + spot.x, y: top + at },
      );
      high = Math.max(high, at + (isDown ? node.width : node.height));
    }
    offset = high + BETWEEN_PARTS;
  }
  return result;
};
