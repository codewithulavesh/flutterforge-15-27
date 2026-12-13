import type { Database } from '../storage/database.js';

/** A delivery remains in SQLite until its receipt appears in a graph checkpoint. */
export class EngineerInbox {
  private readonly delivered = new Set<number>();
  private readonly queued: Array<{ id: number; content: string }> = [];
  private readonly taken = new Set<number>();
  constructor(private readonly db: Database, private readonly threadId: string) {}

  async poll(messages: Array<{ additional_kwargs?: Record<string, unknown> }> = []) {
    const acknowledged = new Set<number>();
    for (const message of messages) {
      const ids = message.additional_kwargs?.inboxReceiptIds;
      if (Array.isArray(ids)) for (const id of ids) {
        if (Number.isSafeInteger(id) && id > 0) acknowledged.add(id);
      }
    }
    for (const id of acknowledged) {
      await this.db.run('DELETE FROM engineer_instructions WHERE thread_id = ? AND id = ?', this.threadId, id);
    }
    const rows = await this.db.all<{ id: number; content: string }>(
      'SELECT id, content FROM engineer_instructions WHERE thread_id = ? ORDER BY id', this.threadId);
    for (const row of rows) {
      if (this.delivered.has(row.id)) continue;
      this.delivered.add(row.id);
      this.queued.push(row);
    }
  }
  take(): string[] {
    return this.queued.splice(0).map(row => { this.taken.add(row.id); return row.content; });
  }
  receipts(): number[] { return [...this.taken]; }
}
