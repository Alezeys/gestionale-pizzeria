FROM node:22-slim

WORKDIR /app

# Strumenti per compilare moduli nativi (better-sqlite3) se il prebuilt non basta
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

RUN mkdir -p /data

EXPOSE 3000

CMD ["npm", "start"]
