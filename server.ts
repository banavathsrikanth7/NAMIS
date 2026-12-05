import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { getRuntimeCapabilities } from "./src/server/config/capabilities.ts";
import { requireAuth } from "./src/server/middleware/auth.ts";
import { chatRouter } from "./src/server/routes/chat.ts";
import { collectionsRouter } from "./src/server/routes/collections.ts";
import { conversationsRouter } from "./src/server/routes/conversations.ts";
import { documentsRouter } from "./src/server/routes/documents.ts";
import { toolsRouter } from "./src/server/routes/tools.ts";
import { voiceRouter } from "./src/server/routes/voice.ts";
import { workspaceRouter } from "./src/server/routes/workspace.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

export function createApp() {
  const app = express();

  // Security headers & JSON limits
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // Public health & capability metadata (no secrets exposed)
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "Nami Multilingual AI Knowledge & Voice Assistant",
      capabilities: getRuntimeCapabilities(),
    });
  });

  app.get("/api", (_req: Request, res: Response) => {
    res.json({ message: "NAMI Backend Running" });
  });

  // Authenticated API routes (Firebase Admin ID token verification + DB user ownership)
  const apiRouter = express.Router();
  apiRouter.use(requireAuth);
  apiRouter.use("/", workspaceRouter);
  apiRouter.use("/conversations", conversationsRouter);
  apiRouter.use("/conversation", conversationsRouter); // legacy alias
  apiRouter.use("/chat", chatRouter);
  apiRouter.use("/documents", documentsRouter);
  apiRouter.use("/collections", collectionsRouter);
  apiRouter.use("/voice", voiceRouter);
  apiRouter.use("/tools", toolsRouter);
  app.use("/api", apiRouter);

  // Centralized error handler (including multer upload errors)
  app.use(
    (
      err: Error & { code?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: "Uploaded file exceeds the maximum allowed size limit.",
        });
        return;
      }
      if (err.code === "LIMIT_FILE_COUNT") {
        res
          .status(400)
          .json({ error: "Too many files uploaded in a single request." });
        return;
      }
      console.error("[Server Error]", err);
      res.status(500).json({ error: "Internal server error." });
    }
  );

  return app;
}

async function startServer(): Promise<void> {
  const app = createApp();

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Nami server running on http://${HOST}:${PORT}`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
