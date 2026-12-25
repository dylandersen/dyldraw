import type { LayoutEdge } from "./layout";

export type Outline = {
  nodes: { id: string; label: string; depth: number; branch: number }[];
  edges: (LayoutEdge & { label?: string })[];
};

const MARKER = /^(?:[-*+•–]|\d+[.)])\s+/;
const ARROW = /\s*(?:-+>|=+>|→)\s*/;

export const MAX_OUTLINE_NODES = 300;

/**
 * Reads a list as a diagram. What's indented belongs to the line above it, and
 * `a -> b` is an arrow. `a -> b: yes` puts a word on it.
 */
export const parseOutline = (text: string): Outline => {
  const nodes: Outline["nodes"] = [];
  const edges: Outline["edges"] = [];
  const named = new Map<string, string>();
  const parents: { indent: number; id: string }[] = [];
  let branches = 0;

  const add = (label: string, depth: number, branch: number) => {
    const id = `node-${nodes.length}`;
    nodes.push({ id, label, depth, branch });
    named.set(label.toLowerCase(), named.get(label.toLowerCase()) ?? id);
    return id;
  };

  for (const line of text.split("\n")) {
    if (!line.trim() || nodes.length >= MAX_OUTLINE_NODES) {
      continue;
    }
    const heading = /^(#{1,6})\s+/.exec(line);
    const indent = heading
      ? heading[1].length - 7
      : line.replace(/\t/g, "    ").search(/\S/);
    const content = line
      .trim()
      .replace(/^#{1,6}\s+/, "")
      .replace(MARKER, "")
      .trim();

    const steps = content.split(ARROW).filter(Boolean);
    if (steps.length > 1) {
      // the word after the colon belongs to the last arrow
      const [last, label] = steps
        .pop()!
        .split(/:\s+(.+)$/)
        .map((part) => part.trim());
      const ids: string[] = [];
      for (const name of [...steps, last]) {
        ids.push(named.get(name.toLowerCase()) ?? add(name, 0, branches++));
      }
      ids.slice(1).forEach((to, index) =>
        edges.push({
          from: ids[index],
          to,
          ...(label && index === ids.length - 2 && { label }),
        }),
      );
      parents.length = 0;
      continue;
    }

    while (parents.length && parents[parents.length - 1].indent >= indent) {
      parents.pop();
    }
    const parent = parents[parents.length - 1];
    const parentNode = nodes.find((node) => node.id === parent?.id);
    const depth = parentNode ? parentNode.depth + 1 : 0;
    // every branch of the first topic has a color of its own
    const branch = depth <= 1 ? branches++ : parentNode!.branch;
    const id = add(content, depth, branch);
    if (parent) {
      edges.push({ from: parent.id, to: id });
    }
    parents.push({ indent, id });
  }
  return { nodes, edges };
};
