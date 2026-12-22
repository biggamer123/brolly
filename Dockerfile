# The bot, for any host that runs containers. It needs two secrets in its environment:
# HOUSE_SECRET (opens and settles markets) and POSTER_SECRET (posts stock prices).
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY bot/package.json bot/
COPY app/package.json app/
RUN npm ci --workspace bot --omit=dev --ignore-scripts --no-audit --no-fund
COPY bot bot
COPY deployments deployments
USER node
# If it ever stops, start it again.
CMD ["sh", "-c", "while true; do node bot/src/run.js; echo 'The bot stopped. Restarting in 10 seconds.'; sleep 10; done"]
