# Final 2: the harness as an OCI image (linux/amd64).
# Entrypoint serves the front door on $PORT (health + describe) AND runs the
# relay loop (the harness connects out to Sim Hours; no public URL needed).
# Model calls go through the addresses Sim Hours supplies at runtime
# (SIMHOURS_MODEL_OPENAI_BASE_URL / _ANTHROPIC_BASE_URL / SIMHOURS_MODEL_API_KEY)
# within SIMHOURS_BUDGET_USD. Product repos push to SIMHOURS_GIT_REMOTE with
# working files in SIMHOURS_WORKDIR. Nothing beyond the world, the model
# service, the git remote and the package mirror is reachable.
FROM node:22-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# dependencies first (layer cache; package mirror is honored by npm config at runtime)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# the harness
COPY tsconfig.json ./
COPY src ./src
COPY test ./test
COPY docs ./docs
COPY mold ./mold

# runtime identity for product commits (the harness's own, per DESIGN.md)
RUN git config --global user.name "solomons-harness" \
 && git config --global user.email "harness@solomons-harness.local" \
 && git config --global init.defaultBranch main \
 && git config --global --add safe.directory '*'

# data, products, checks live in the workdir Sim Hours provides (or /app/data)
ENV HARNESS_DATA_DIR=/app/data PORT=8080
VOLUME ["/app/data"]

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# tsx stays a devDependency in package.json; bring it in for the runtime too
RUN npm i --no-save tsx typescript@5 @types/node@22

ENTRYPOINT ["npx", "tsx", "src/index.ts"]
