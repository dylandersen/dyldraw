import type { SocketId } from "@excalidraw/excalidraw/types";

type Position = { x: number; y: number };

/**
 * Positions of other people's cursors arrive several times a second. Gliding in
 * between makes them look live.
 */
export class CursorGlide {
  private cursors = new Map<SocketId, { at: Position; to: Position }>();
  private frame: number | null = null;

  constructor(
    private readonly onMove: (positions: Map<SocketId, Position>) => void,
  ) {}

  /** Returns where to draw it for now. */
  moveTo(id: SocketId, { x, y }: Position): Position {
    const at = this.cursors.get(id)?.at ?? { x, y };
    this.cursors.set(id, { at, to: { x, y } });
    this.frame ??= requestAnimationFrame(this.step);
    return at;
  }

  clear() {
    this.cursors.clear();
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
  }

  private step = () => {
    this.frame = null;
    const moved = new Map<SocketId, Position>();
    for (const [id, cursor] of this.cursors) {
      const { at, to } = cursor;
      if (at.x === to.x && at.y === to.y) {
        continue;
      }
      const isClose = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) < 0.5;
      cursor.at = isClose
        ? to
        : { x: at.x + (to.x - at.x) * 0.3, y: at.y + (to.y - at.y) * 0.3 };
      moved.set(id, cursor.at);
    }
    if (moved.size) {
      this.onMove(moved);
      this.frame ??= requestAnimationFrame(this.step);
    }
  };
}
