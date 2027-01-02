import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  // API Routes fallback for preview
  app.post("/api/chat", async (req, res) => {
    const { message, tone } = req.body;
    res.json({
      reply: `สวัสดีค่ะ! ปุยฝ้าย AI ได้รับข้อความของคุณแล้วค่ะ (${tone || 'cheerful'}): "${message || 'สวัสดี'}"`,
      audio_url: null,
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`PuiFai AI preview server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(console.error);
