import { and, asc, desc, eq, gte, sql, TransactionRollbackError } from "drizzle-orm";
import type { Db } from "./dataset.ts";
import * as schema from "./schema.ts";

type Message = Record<string, unknown>;

/** Creates a conversation, or returns null when the ID is not this user's. */
export async function openConversation(db: Db, userId: string, id?: string): Promise<string | null> {
  const { conversation } = schema;
  if (id === undefined) return (await db.insert(conversation).values({ userId }).returning())[0]!.id;
  const [found] = await db.select().from(conversation).where(and(eq(conversation.id, id), eq(conversation.userId, userId)));
  return found?.id ?? null;
}

/** The latest messages, oldest first. Call only with an ID from openConversation. */
export async function loadMessages(db: Db, conversationId: string, limit: number) {
  const { chatMessage: m } = schema;
  const rows = await db.select({ position: m.position, message: m.message, ageSeconds: sql<number>`extract(epoch from clock_timestamp() - ${m.createdAt})::float8` })
    .from(m).where(eq(m.conversationId, conversationId)).orderBy(desc(m.position)).limit(limit);
  return rows.reverse();
}

/** Everything the person wrote in this conversation, oldest first, also what the model no longer gets. */
export async function personTexts(db: Db, conversationId: string): Promise<string[]> {
  const { chatMessage: m } = schema;
  const rows = await db.select({ text: sql<string | null>`${m.message}->>'content'` }).from(m)
    .where(and(eq(m.conversationId, conversationId), sql`${m.message}->>'role' = 'user'`)).orderBy(asc(m.position));
  return rows.flatMap((row) => row.text ?? []);
}

/** Returns false if another turn wrote at this position first. */
export async function saveMessages(db: Db, input: { conversationId: string; turnId: string; position: number; messages: Message[] }): Promise<boolean> {
  const { conversationId, turnId, position, messages } = input;
  // One statement, so either all of them are saved or none.
  const saved = await db.transaction(async (tx) => {
    const rows = await tx.insert(schema.chatMessage).values(messages.map((message, i) => ({ conversationId, turnId, position: position + i, message })))
      .onConflictDoNothing().returning({ position: schema.chatMessage.position });
    if (rows.length !== messages.length) tx.rollback();
    return true;
  }).catch((error: unknown) => {
    if (error instanceof TransactionRollbackError) return false;
    throw error;
  });
  return saved;
}

/** Records a tool call before it runs. Returns null if this call was already recorded: it must not run again. */
export async function startExecution(db: Db, call: { conversationId: string; turnId: string; toolCallId: string; toolName: string; args: Message }): Promise<string | null> {
  const [row] = await db.insert(schema.toolExecution).values(call).onConflictDoNothing().returning({ id: schema.toolExecution.id });
  return row?.id ?? null;
}

export async function finishExecution(db: Db, id: string, status: "succeeded" | "failed", result: Message): Promise<void> {
  await db.update(schema.toolExecution).set({ status, result, finishedAt: sql`clock_timestamp()` }).where(eq(schema.toolExecution.id, id));
}

export async function recordUsage(db: Db, usage: typeof schema.providerUsage.$inferInsert): Promise<void> {
  await db.insert(schema.providerUsage).values(usage);
}

/** Millionths of a US dollar spent: by everyone in total and today (UTC), and by this user today. */
export async function spending(db: Db, userId: string) {
  const { providerUsage: u } = schema;
  const today = sql`date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
  const [row] = await db.select({
    total: sql<number>`coalesce(sum(${u.costMicroUsd}), 0)::float8`,
    today: sql<number>`coalesce(sum(${u.costMicroUsd}) filter (where ${gte(u.createdAt, today)}), 0)::float8`,
    userToday: sql<number>`coalesce(sum(${u.costMicroUsd}) filter (where ${gte(u.createdAt, today)} and ${eq(u.userId, userId)}), 0)::float8`,
  }).from(u);
  return row!;
}

export async function listExecutions(db: Db, conversationId: string) {
  return db.select().from(schema.toolExecution).where(eq(schema.toolExecution.conversationId, conversationId)).orderBy(asc(schema.toolExecution.createdAt));
}
