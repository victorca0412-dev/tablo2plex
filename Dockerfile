FROM node:24

WORKDIR /app

# install ffmpeg
RUN apt-get update && apt-get install -y --no-install-recommends \
  ffmpeg \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/*

# install the exact dependency versions from the lockfile.
# npm records the GitHub-hosted keypress dep as git+ssh; there are no ssh keys
# in a build, so fetch it over https (still pinned to the locked commit).
COPY package.json package-lock.json /app/
RUN git config --global url."https://github.com/".insteadOf "ssh://git@github.com/" \
  && npm ci --omit=dev --ignore-scripts \
  && npm cache clean --force

COPY . /app

EXPOSE 8181

# The app keeps a .env in its working dir (/app) and may append missing keys;
# real values come from ENV below, which dotenv never overrides.
# /output holds creds.bin (Tablo account token) and the lineup/guide files;
# owned by the non-root node user (uid 1000). Mount a host dir owned by
# uid 1000, mode 700.
RUN mkdir /output && chown node:node /output \
  && cp /app/.env.example /app/.env && chown node:node /app/.env
USER node

# Every option reads its env var directly (commander .env()). There are
# deliberately NO USER_NAME/USER_PASS defaults: with no creds.bin the app
# prompts for email/password, so run the first login interactively:
#   docker compose run --rm -it tablo2plex
ENV OUT_DIR="/output" \
    PORT="8181" \
    NAME="Tablo 4th Gen Proxy" \
    DEVICE_ID="12345678" \
    LINEUP_UPDATE_INTERVAL="30" \
    CREATE_XML="false" \
    GUIDE_DAYS="2" \
    INCLUDE_PSEUDOTV_GUIDE="false" \
    LOG_LEVEL="info" \
    SAVE_LOG="false" \
    GUIDE_UPDATE_INTERVAL="24" \
    INCLUDE_OTT="true"

CMD ["node", "app.js"]
