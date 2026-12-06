FROM node:20-alpine

# Install Python 3 and MCP stdio client for the read-only Lytehouse bridge
RUN apk add --no-cache python3 py3-pip py3-requests py3-urllib3 \
    && pip3 install --break-system-packages --no-cache-dir mcp

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY . ./

EXPOSE 5000

ENV PORT=5000
ENV NODE_ENV=production
ENV PYTHON_BIN=python3

CMD ["node", "index.js"]
