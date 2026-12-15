# Serveur de montage des créas (Railway). Construit depuis la racine du dépôt :
# le moteur lit aussi src/lib/gen/recipe.ts (les types et la cadence des recettes).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg fonts-noto-color-emoji fonts-noto-core ca-certificates \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev libxfixes3 \
    libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/renderer
COPY renderer/package.json renderer/package-lock.json ./
RUN npm ci --no-audit --no-fund
# Le navigateur de Remotion, téléchargé une fois dans l'image.
RUN node --input-type=module -e "import { ensureBrowser } from '@remotion/renderer'; await ensureBrowser();"
COPY src/lib/gen/recipe.ts /app/src/lib/gen/recipe.ts
COPY renderer/ ./
CMD ["node", "--import", "tsx", "worker.ts"]
