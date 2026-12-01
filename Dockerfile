# syntax=docker/dockerfile:1

FROM node:22-slim AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    HOST=0.0.0.0 \
    HILAL_ENABLE_DEMO_AUTH=0

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl nginx nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r ./backend/requirements.txt

COPY backend/ ./backend/
COPY --from=frontend-builder /build/frontend/.output ./frontend/.output

RUN cat <<'EOF' > /etc/nginx/sites-available/default
server {
    listen 8080 default_server;
    listen [::]:8080 default_server;
    server_name _;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /docs {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
    }

    location /openapi.json {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

RUN cat <<'EOF' > /app/start.sh
#!/usr/bin/env bash
set -eu

cd /app/backend
uvicorn api.main:app --host 127.0.0.1 --port 8000 &
API_PID=$!

cd /app/frontend
PORT=3000 HOST=127.0.0.1 node .output/server/index.mjs &
WEB_PID=$!

nginx -g "daemon off;" &
NGINX_PID=$!

trap 'kill "$API_PID" "$WEB_PID" "$NGINX_PID" 2>/dev/null || true' INT TERM
wait -n "$API_PID" "$WEB_PID" "$NGINX_PID"
EOF
RUN chmod +x /app/start.sh

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/api/healthz || exit 1

CMD ["/app/start.sh"]
