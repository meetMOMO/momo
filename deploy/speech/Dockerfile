FROM node:26.12.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng && rm -rf /var/lib/apt/lists/*
COPY synth.mjs /srv/synth.mjs
USER node
CMD ["node", "/srv/synth.mjs"]
