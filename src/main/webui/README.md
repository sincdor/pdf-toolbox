# PDF Toolbox frontend

Use the [root README](../../../README.md) for local development and the
[Vercel guide](../../../docs/VERCEL.md) for Git deployments. From this directory
`npm run dev` starts the editor alone and `npm run dev:site` starts the public site.
The root command starts both.

Production builds require distinct HTTPS origins. The editor owns the root service
worker scope on its origin. See [origin separation](docs/P2-DEPLOYMENT.md) before
reusing a domain. The current browser suite verifies isolation in `e2e/run.mjs`.
The historical `e2e/isolation.mjs` targets the old embedded architecture.
