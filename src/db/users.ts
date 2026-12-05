import { eq } from "drizzle-orm";
import { db } from "./index.ts";
import { userPreferences, users } from "./schema.ts";

export interface SyncedUser {
  id: number;
  uid: string;
  email: string;
  name: string | null;
  photoUrl: string | null;
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  name?: string | null,
  photoUrl?: string | null
): Promise<SyncedUser> {
  try {
    const [record] = await db
      .insert(users)
      .values({
        uid,
        email,
        name: name ?? null,
        photoUrl: photoUrl ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          name: name ?? undefined,
          photoUrl: photoUrl ?? undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .insert(userPreferences)
      .values({ userId: record.id })
      .onConflictDoNothing({ target: userPreferences.userId });

    return record;
  } catch (error) {
    console.error("Failed to sync user in PostgreSQL:", error);
    throw new Error("Database operation failed while syncing user profile.", {
      cause: error,
    });
  }
}

export async function getUserPreferences(userId: number) {
  try {
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    if (prefs) return prefs;

    const [created] = await db
      .insert(userPreferences)
      .values({ userId })
      .onConflictDoNothing({ target: userPreferences.userId })
      .returning();

    if (created) return created;

    const [refetched] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);

    return refetched;
  } catch (error) {
    console.error("Failed to fetch user preferences:", error);
    throw new Error("Database operation failed while loading preferences.", {
      cause: error,
    });
  }
}

export async function updateUserPreferences(
  userId: number,
  updates: Partial<{
    preferredLanguage: string;
    preferredProvider: string;
    preferredModel: string;
    preferredVoice: string;
    voiceAutoPlay: boolean;
    theme: string;
    systemPrompt: string | null;
  }>
) {
  try {
    const [updated] = await db
      .insert(userPreferences)
      .values({
        userId,
        ...updates,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          ...updates,
          updatedAt: new Date(),
        },
      })
      .returning();

    return updated;
  } catch (error) {
    console.error("Failed to update user preferences:", error);
    throw new Error("Database operation failed while saving preferences.", {
      cause: error,
    });
  }
}
