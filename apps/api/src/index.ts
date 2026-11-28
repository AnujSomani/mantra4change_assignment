import { geminiWriter } from "./writer.ts";
import path from "node:path";
import { createDb } from "./db.ts";
import pino from "pino";
import { createApp } from "./app.ts";
import { createRepository } from "./repository.ts";
import { date } from "./validation.ts";

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}
const db = createDb();
const logger = pino();
const dataRoot = path.resolve("data");
const reviewAsOf = process.env.REVIEW_AS_OF;
const app = createApp(createRepository(db, dataRoot), {
  dataRoot,
  writer:
    process.env.AI_ENABLED === "true" &&
    process.env.GEMINI_API_KEY &&
    process.env.GEMINI_MODEL
      ? geminiWriter(process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL)
      : undefined,
  logger,
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
  importKey: process.env.IMPORT_API_KEY,
  reviewAsOf: reviewAsOf ? date.parse(reviewAsOf) : undefined,
});
const server = app.listen(port, process.env.HOST ?? "127.0.0.1", () =>
  logger.info({ port }, "PBL API listening"),
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () =>
    server.close(() => {
      void db.$disconnect();
    }),
  );
}
