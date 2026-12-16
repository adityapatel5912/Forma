FROM node:22-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

COPY mcp/package.json mcp/pnpm-lock.yaml ./mcp/
RUN cd mcp && pnpm install --frozen-lockfile

COPY mcp ./mcp
COPY apps/browser ./apps/browser
COPY assets ./assets
COPY spec ./spec
COPY ["benchmarks/2nd Official/Forma", "./benchmarks/2nd Official/Forma"]

RUN cd mcp && pnpm build

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=10000
ENV FORMA_FONT_MODE=bundled-inter
ENV FORMA_DEMO_SANDBOX=1

EXPOSE 10000

CMD ["node", "mcp/dist/cli/index.js", "serve", "-p", "benchmarks/2nd Official/Forma/project.forma.json", "--port", "10000"]
