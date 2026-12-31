# taczhed tools

Small tools that run in the browser, published on GitHub Pages.

```bash
npm install
npm run dev      # preview, also from a phone on the same network
npm test
npm run build    # output in dist/
```

## Adding a tool

Create a `src/<slug>/` folder with two files:

- `index.html`: the tool's page
- `tool.json`: `{ "name": "Name", "description": "One-sentence description." }`

The tool then appears on the home page by itself, at `/<slug>/`.
Shared styles live in `src/shared/base.css`.

## Publishing

In the GitHub repository settings choose Settings, Pages, Source: GitHub Actions.
From then on, every push to `main` publishes the site.
