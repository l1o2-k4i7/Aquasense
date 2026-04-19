# ── Node.js App (aquapro dashboard) ─────────────────────────────────────────
# Uses Node 16 (LTS) – available on ARM64 Jetson Nano via Docker
FROM node:16-bullseye-slim

WORKDIR /app

# Install dependencies first (cache layer)
COPY aquapro/package.json aquapro/package-lock.json* ./
RUN npm install --production

# Copy all application source (public/ is included from the cloned repo)
COPY aquapro/ .

EXPOSE 5000

CMD ["node", "server.js"]
