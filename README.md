# GordonTartan

A fork of [Tartanify.com](https://tartanify.com) — a collection of over 5,000 tartan patterns available to browse, explore, download, and customise.

## Acknowledgements

This project is based on the original work of **[PeHaa](https://pehaa.com)** (Paulina Hetman) and **[Joe Vains](https://twitter.com/joevains)** (Sylvain Guizard). The original [Tartanify.com](https://tartanify.com) was conceived during a trip to Scotland, with the goal of making the vast wealth of tartan patterns freely accessible on the web. All credit for the original design, development, and data sourcing goes to them.

- Original repository: [github.com/pehaa/tartanify](https://github.com/pehaa/tartanify)
- Tartan data sourced from the [Scottish Register of Tartans](https://www.tartanregister.gov.uk/index)

## Current Functionality

- **Browse 5,000+ tartans** — explore the full collection via an A–Z alphabetical index
- **Individual tartan pages** — each tartan has a dedicated page showing its pattern, colour palette, and threadcount, with a link to its official entry in the Scottish Register of Tartans
- **SVG download** — download any tartan as a seamless, repeating SVG tile
- **PNG download** — download any tartan as a PNG image
- **Search** — find tartans by name using the built-in search widget (fuzzy + wildcard matching via Lunr.js)
- **Previous / next navigation** — step through the collection from any individual tartan page
- **Random tartan** — jump to a randomly selected official tartan
- **Tartan editor** — create and save custom tartan variants with a live SVG preview

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | [Astro](https://astro.build) v5 (SSR mode) |
| Interactive components | React 19 |
| Hosting | Cloudflare Workers + Pages |
| Database | Cloudflare D1 (SQLite) |
| Search index | Lunr.js (pre-built at build time) |
| Language | TypeScript (strict) |

Tartan patterns are generated programmatically as SVG from palette and threadcount data stored in a Cloudflare D1 database, seeded from the original CSV supplied by the Scottish Register of Tartans.

## Development / Fork setup

If you work from a **fork** (e.g. you open PRs into another repo), point `origin` at **your fork** and add `upstream` for the repo you contribute to:

```bash
# See current remotes
git remote -v

# If origin points at the wrong repo, fix it:
# 1. Rename current origin to upstream (the repo you're contributing to)
git remote rename origin upstream

# 2. Add your fork as origin (replace YOUR_USERNAME with your GitHub username)
git remote add origin git@github.com:YOUR_USERNAME/GordonTartan.git

# 3. Push branches and set upstream to your fork
git push -u origin main
git push -u origin <your-feature-branch>
```

Then use `git push origin <branch>` to push to your fork and open PRs from there.

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org) 24 (pinned in `.nvmrc`; run `nvm use`)
- A [Cloudflare account](https://cloudflare.com) signed in with the Cloudflare CLI (`npx cf auth login`)

### Install dependencies

```bash
npm install
```

### Seed the local database

```bash
npm run db:migrate:local
npm run seed
```

`npm run seed` only touches the local D1 in `.cloudflare/state`, and does nothing if it has already
run there (delete that folder to start over). `npm run seed:remote` loads the production database;
there is no undo, so use it only on an empty database.

### Admin token

Saving a tartan (`POST /api/tartans`) requires an admin token. Without it set, every save
is refused.

```bash
echo 'ADMIN_TOKEN="pick-a-long-random-string"' >> .dev.vars   # local
npx wrangler secret put ADMIN_TOKEN --name gordon-tartan       # production
```

The create and edit pages ask for the token on first save and remember it in that browser.

### Run the development server

```bash
npm run dev
```

`astro dev` runs pages in `workerd` (the Workers runtime) with the local D1, so it matches
production. To check a production build the same way: `npm run build && npm run preview`.

### Run tests and type checks

```bash
npm test
npm run test:coverage    # with v8 coverage and the floor check
npm run typecheck
```

`vitest.config.ts` sets coverage floors (`coverage.thresholds`) over the TypeScript/TSX code in
`src/`. CI fails a PR that drops below any of them, and PRs get a coverage comment. Running
`npm run test:coverage` locally raises the floors to the new whole-number coverage whenever it
improves, and never lowers them; commit the updated config with your tests.

### Build for production

```bash
npm run build
```

### Deploy to Cloudflare

The Worker's name and bindings are in `cloudflare.config.ts`. `npm run build` writes the site to
`.cloudflare/output`, and `cf` deploys that.

Cloudflare Workers Builds deploys every push to `main` and uploads a preview for other branches. Its
commands are in the dashboard, not in this repo (**Workers & Pages → gordon-tartan → Settings → Builds**):

| Setting | Command |
|---|---|
| Build command | `npm run build` |
| Deploy command | `npm run db:migrate:remote && npx cf deploy --prebuilt` |
| Version command (other branches) | `npx cf workers versions create --prebuilt` |

Merging to `main` applies new database migrations before deploying. Previews of other branches don't run
migrations, and they use the production database.

To do the same by hand:

```bash
npm run deploy
```
