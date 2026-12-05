import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "../../../db/index.ts";
import {
  conversationSummaries,
  messages,
  userMemories,
} from "../../../db/schema.ts";
import { estimateTokens } from "../documents/chunker.ts";
import { getLLMProvider } from "../llm/registry.ts";
import type { ChatTurn } from "../llm/types.ts";

const MAX_HISTORY_TOKENS = 3600;
const SUMMARIZE_THRESHOLD = 12;

export interface ContextWindowResult {
  historyTurns: ChatTurn[];
  memoryContextBlock: string;
  summaryUsed: boolean;
  totalMessagesInThread: number;
}

export async function buildConversationContext(params: {
  userId: number;
  conversationId: number;
}): Promise<ContextWindowResult> {
  const [allMessages, summaryRows, memoryRows] = await Promise.all([
    db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
      })
      .from(messages)
      .where(eq(messages.conversationId, params.conversationId))
      .orderBy(asc(messages.createdAt)),
    db
      .select()
      .from(conversationSummaries)
      .where(
        and(
          eq(conversationSummaries.conversationId, params.conversationId),
          eq(conversationSummaries.userId, params.userId)
        )
      )
      .limit(1),
    db
      .select()
      .from(userMemories)
      .where(eq(userMemories.userId, params.userId))
      .orderBy(desc(userMemories.createdAt))
      .limit(15),
  ]);

  // Select most recent messages within MAX_HISTORY_TOKENS budget
  const selected: ChatTurn[] = [];
  let tokenBudget = 0;

  for (let i = allMessages.length - 1; i >= 0; i--) {
    const msg = allMessages[i];
    if (msg.role !== "user" && msg.role !== "assistant") continue;
    const cost = estimateTokens(msg.content);
    if (selected.length > 0 && tokenBudget + cost > MAX_HISTORY_TOKENS) {
      break;
    }
    selected.unshift({
      role: msg.role as "user" | "assistant",
      content: msg.content,
    });
    tokenBudget += cost;
  }

  const parts: string[] = [];
  const existingSummary = summaryRows[0];
  if (existingSummary?.summary) {
    parts.push(`EARLIER CONVERSATION SUMMARY:\n${existingSummary.summary}`);
  }

  if (memoryRows.length > 0) {
    const memoryList = memoryRows
      .map((m) => `- [${m.category}] ${m.content}`)
      .join("\n");
    parts.push(`USER-APPROVED ACCOUNT MEMORIES:\n${memoryList}`);
  }

  return {
    historyTurns: selected,
    memoryContextBlock: parts.join("\n\n"),
    summaryUsed: Boolean(existingSummary?.summary),
    totalMessagesInThread: allMessages.length,
  };
}

export async function maybeUpdateConversationSummary(params: {
  userId: number;
  conversationId: number;
  providerName?: string;
}): Promise<void> {
  try {
    const allMessages = await db
      .select({
        role: messages.role,
        content: messages.content,
      })
      .from(messages)
      .where(eq(messages.conversationId, params.conversationId))
      .orderBy(asc(messages.createdAt));

    if (allMessages.length < SUMMARIZE_THRESHOLD) return;

    const [existing] = await db
      .select()
      .from(conversationSummaries)
      .where(
        and(
          eq(conversationSummaries.conversationId, params.conversationId),
          eq(conversationSummaries.userId, params.userId)
        )
      )
      .limit(1);

    // Re-summarize every 8 new messages
    if (
      existing &&
      allMessages.length - existing.messageCountCovered < 8
    ) {
      return;
    }

    const provider = getLLMProvider(params.providerName);
    if (!provider.isConfigured()) return;

    const transcript = allMessages
      .slice(0, -4) // summarize everything except the newest 4 turns
      .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 800)}`)
      .join("\n");

    const result = await provider.generate({
      systemInstruction:
        "Summarize the key facts, decisions, user goals, and open questions from this conversation concisely in under 180 words.",
      messages: [{ role: "user", content: transcript }],
    });

    if (!result.text.trim()) return;

    await db
      .insert(conversationSummaries)
      .values({
        conversationId: params.conversationId,
        userId: params.userId,
        summary: result.text.trim(),
        messageCountCovered: allMessages.length - 4,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: conversationSummaries.conversationId,
        set: {
          summary: result.text.trim(),
          messageCountCovered: allMessages.length - 4,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    console.warn("Conversation summarization skipped:", err);
  }
}
