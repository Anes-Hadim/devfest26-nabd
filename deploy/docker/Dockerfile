# One image for every machine of the simulated network: department PCs, gateways,
# mission control and the demo runner. The staff interface is built once and served
# by each department PC itself (no Internet needed at run time).

FROM node:22-alpine AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY ui/ ./
RUN npm run build

FROM docker:28-cli AS dockercli

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app NABD_HOST=0.0.0.0
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY nabd/ nabd/
COPY scripts/ scripts/
COPY config/H-A.json config/H-B.json config/H-C.json config/
COPY fixtures/ fixtures/
COPY .env .env
COPY deploy/docker/init.py deploy/docker/init.py
COPY --from=ui /ui/out ui/out
# only mission control uses it, to stop and start the other containers
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
RUN useradd --uid 10001 --create-home nabd \
 && mkdir -p /app/data /app/net /disks/H-A /disks/H-B /disks/H-C \
 && chown -R nabd /app/data /app/net /disks
USER nabd
