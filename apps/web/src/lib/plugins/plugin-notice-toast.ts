import { createClientUuid } from "@/lib/client-id";

export interface PluginNoticeToast {
  id: string;
  message: string;
  createdAt: number;
}

export const PLUGIN_NOTICE_AUTO_DISMISS_MS = 4500;
export const MAX_VISIBLE_PLUGIN_NOTICES = 3;
const MAX_PLUGIN_NOTICE_LENGTH = 500;

interface InternalNoticeEntry {
  item: PluginNoticeToast;
  timer: ReturnType<typeof setTimeout> | null;
}

export class PluginNoticeManager {
  private readonly entries: InternalNoticeEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly autoDismissMs: number;
  private readonly maxVisible: number;
  private snapshot: PluginNoticeToast[] = [];

  constructor(options?: { autoDismissMs?: number; maxVisible?: number }) {
    this.autoDismissMs = options?.autoDismissMs ?? PLUGIN_NOTICE_AUTO_DISMISS_MS;
    this.maxVisible = Math.max(1, options?.maxVisible ?? MAX_VISIBLE_PLUGIN_NOTICES);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PluginNoticeToast[] => this.snapshot;

  push(rawMessage: string): string | null {
    const message = typeof rawMessage === "string"
      ? rawMessage.trim().slice(0, MAX_PLUGIN_NOTICE_LENGTH)
      : "";
    if (!message) return null;

    const existingIndex = this.entries.findIndex((entry) => entry.item.message === message);
    if (existingIndex !== -1) {
      const [existing] = this.entries.splice(existingIndex, 1);
      if (existing.timer !== null) clearTimeout(existing.timer);
      existing.item = { ...existing.item, createdAt: Date.now() };
      existing.timer = this.scheduleDismiss(existing.item.id);
      this.entries.push(existing);
      this.emit();
      return existing.item.id;
    }

    while (this.entries.length >= this.maxVisible) {
      const evicted = this.entries.shift();
      if (evicted?.timer !== null && evicted?.timer !== undefined) {
        clearTimeout(evicted.timer);
      }
    }

    const id = `notice_${createClientUuid().replace(/-/g, "")}`;
    const entry: InternalNoticeEntry = {
      item: { id, message, createdAt: Date.now() },
      timer: this.scheduleDismiss(id),
    };
    this.entries.push(entry);
    this.emit();
    return id;
  }

  dismiss = (id: string): void => {
    const index = this.entries.findIndex((entry) => entry.item.id === id);
    if (index === -1) return;
    const [removed] = this.entries.splice(index, 1);
    if (removed.timer !== null) clearTimeout(removed.timer);
    this.emit();
  };

  dispose(): void {
    if (this.entries.length === 0) return;
    for (const entry of this.entries) {
      if (entry.timer !== null) clearTimeout(entry.timer);
    }
    this.entries.length = 0;
    this.emit();
  }

  private scheduleDismiss(id: string): ReturnType<typeof setTimeout> | null {
    if (this.autoDismissMs <= 0) return null;
    return setTimeout(() => {
      this.dismiss(id);
    }, this.autoDismissMs);
  }

  private emit(): void {
    this.snapshot = this.entries.map((entry) => entry.item);
    for (const listener of this.listeners) listener();
  }
}
