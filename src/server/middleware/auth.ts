import type { NextFunction, Request, Response } from "express";
import type { DecodedIdToken } from "firebase-admin/auth";
import { adminAuth } from "../lib/firebase-admin.ts";
import { getOrCreateUser } from "../../db/users.ts";
import type { SyncedUser } from "../../db/users.ts";

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  currentUser?: SyncedUser;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: Missing Bearer token" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Unauthorized: Empty token" });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;

    const email = decoded.email ?? `${decoded.uid}@users.nami.local`;
    const dbUser = await getOrCreateUser(
      decoded.uid,
      email,
      typeof decoded.name === "string" ? decoded.name : null,
      typeof decoded.picture === "string" ? decoded.picture : null
    );
    req.currentUser = dbUser;
    next();
  } catch (error) {
    console.error("Firebase ID token verification failed:", error);
    res.status(401).json({ error: "Unauthorized: Invalid or expired token" });
  }
};
