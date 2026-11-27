import { DurableObject } from "cloudflare:workers";

export interface DraftItem {
  productId: string;
  quantity: number;
}

export interface DraftOrder {
  customerId?: string;
  items: DraftItem[];
  updatedAt: string;
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export class UserState extends DurableObject<Env> {
  async checkRateLimit(): Promise<{ allowed: boolean; retryAfterSec?: number }> {
    const now = Date.now();
    const recent =
      (await this.ctx.storage.get<number[]>("writeTimestamps")) ?? [];
    const active = recent.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

    if (active.length >= RATE_LIMIT_MAX) {
      const oldest = active[0] ?? now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000),
      );
      await this.ctx.storage.put("writeTimestamps", active);
      return { allowed: false, retryAfterSec };
    }

    active.push(now);
    await this.ctx.storage.put("writeTimestamps", active);
    return { allowed: true };
  }

  async getDraft(): Promise<DraftOrder> {
    return (
      (await this.ctx.storage.get<DraftOrder>("draft")) ?? {
        items: [],
        updatedAt: new Date().toISOString(),
      }
    );
  }

  async addToDraft(
    customerId: string | undefined,
    item: DraftItem,
  ): Promise<DraftOrder> {
    const draft = await this.getDraft();
    if (customerId) {
      draft.customerId = customerId;
    }
    const existing = draft.items.find((i) => i.productId === item.productId);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      draft.items.push(item);
    }
    draft.updatedAt = new Date().toISOString();
    await this.ctx.storage.put("draft", draft);
    await this.ctx.storage.setAlarm(Date.now() + DRAFT_TTL_MS);
    return draft;
  }

  async clearDraft(): Promise<void> {
    await this.ctx.storage.delete("draft");
  }

  async alarm(): Promise<void> {
    const draft = await this.ctx.storage.get<DraftOrder>("draft");
    if (!draft) return;
    if (Date.now() - new Date(draft.updatedAt).getTime() >= DRAFT_TTL_MS) {
      await this.ctx.storage.delete("draft");
    }
  }
}
