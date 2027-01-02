# Allowealth Docs - Agent Instructions

## Overview

This is the documentation site for Allowealth, deployed to Cloudflare Pages at `docs.allowealth.io`. It uses Astro 7 with the Starlight documentation theme.

## Tech Stack

| Category   | Technology                     |
| ---------- | ------------------------------ |
| Framework  | Astro 7.x (static output)      |
| Theme      | @astrojs/starlight             |
| Styling    | Custom CSS (Starlight + brand) |
| Sitemap    | @astrojs/sitemap               |
| Deployment | Cloudflare Pages               |
| Pictures   | `src/assets/screenshots/`      |

## Project Structure

```
apps/docs/
├── src/
│   ├── content/
│   │   └── docs/          # Documentation content (Markdown/MDX)
│   │       ├── index.mdx          # Homepage
│   │       ├── getting-started.md
│   │       ├── self-host*.md      # Run your own server
│   │       ├── changelog.mdx      # What's new, by version
│   │       ├── end-users/         # User guides
│   │       ├── admins/            # Release procedure
│   │       ├── developers/        # Developer guides
│   │       └── reference/         # Reference docs
│   ├── assets/screenshots/    # Phone pictures, WebP
│   ├── components/Screen.astro # Shows one picture with alt text and caption
│   └── styles/
│       └── brand.css      # Custom brand styling
├── public/                # Static assets (favicon.svg)
├── astro.config.mjs       # Astro + Starlight configuration
├── wrangler.toml          # Cloudflare Pages config
└── package.json           # Dependencies
```

## Content Organization

The documentation is organized by audience:

| Directory     | Audience        | Purpose                              |
| ------------- | --------------- | ------------------------------------ |
| `end-users/`  | End users       | Daily workflows, feature guides      |
| `self-host*`  | Household admin | Start, back up, update, restore      |
| `admins/`     | Developers      | Release procedure                    |
| `developers/` | Developers      | Local setup, contribution guidelines |
| `reference/`  | All             | Commands, API, architecture          |

## Adding New Documentation

### 1. Create the file

Add a new `.md` or `.mdx` file in the appropriate `src/content/docs/` subdirectory:

```markdown
---
title: Page Title
description: Brief description for SEO.
---

# Page Title

Content here...
```

### 2. Update the sidebar

Add the page to `astro.config.mjs`. The menu shows the page title, so leave out a separate label:

```javascript
sidebar: [
  {
    label: 'Every day',
    items: [{ slug: 'end-users/your-new-page' }],
  },
];
```

### 3. Add frontmatter

Required frontmatter fields:

| Field         | Required | Description                              |
| ------------- | -------- | ---------------------------------------- |
| `title`       | Yes      | Page title (appears in browser tab, SEO) |
| `description` | No       | Meta description for SEO                 |
| `draft`       | No       | Set to `true` to hide from production    |

## Screenshots and Images

New pictures live in the repository, in `src/assets/screenshots/`. The build gives each one an address with a content hash, so a changed picture gets a new address.

For a new or replaced picture:

1. Capture a local build with the demo seed (`bun run db:seed`). Use only demo data, and look at every picture for names, amounts or addresses that are not from the seed.
2. Save it as WebP, 780x1600 pixels (390x800 at 2x) and at most 100 KB, as `src/assets/screenshots/<name>.webp`. To replace a picture, overwrite its file.
3. Show it in an `.mdx` page with `Screen`. The build fails when the name has no file:

   ```mdx
   <Screen name="budget" alt="What the picture shows" caption="Short caption" />
   ```

4. From the repository root, run `bun run docs:build && CHECK_STATIC_BUILD=apps/docs bun test ./tests/architecture/docs-migration-guide.test.ts`. It fails on another format, a file over 100 KB or other dimensions.

No page uses the older pictures at `https://images.allowealth.io/`, in the Cloudflare R2 bucket `allowealth-docs-screenshots`. Leave them there, and do not upload new ones.

## Development Commands

```bash
# Install dependencies
bun install

# Start dev server (http://localhost:4321)
bun run dev

# Build for production
bun run build

# Preview production build locally
bun run preview
```

## Deployment to Cloudflare Pages

Follow the [static CSP rules](../../.claude/rules/backend/deployment.md#content-security-policy).

### Manual Deployment

Run the manual deploy only with approval for the target Pages project.

```bash
# Build the site
bun run build

# Deploy using wrangler
bunx wrangler pages deploy
```

### Automatic Deployment (GitHub Actions)

The docs deploy automatically on pushes to `main` that affect `apps/docs/**`:

- Workflow: `.github/workflows/deploy-docs-site.yml`
- Trigger: Push to `main` branch with changes in `apps/docs/**`

### First-Time Setup (Cloudflare Pages)

1. **Create Pages project** in Cloudflare Dashboard:
   - Project name: `allowealth-docs`
   - Production branch: `main`

2. **Configure build settings**:
   - Build command: `bun run build`
   - Build output directory: `dist`
   - Root directory: `apps/docs`

3. **Add custom domain**:
   - Add `docs.allowealth.io` as a custom domain
   - Configure DNS to point to Cloudflare Pages

4. **Create the R2 bucket** that `wrangler.toml` binds (older pictures):
   ```bash
   wrangler r2 bucket create allowealth-docs-screenshots
   ```

## Starlight Customization

### Custom CSS

Add custom styles in `src/styles/brand.css`:

```css
/* Custom brand colors */
:root {
  --sl-color-accent: #10b981;
}
```

### Components

Starlight provides built-in components:

- `<Card>` - Info cards
- `<CardGrid>` - Grid of cards
- `<LinkCard>` - Card with link
- `<Tabs>` / `<TabItem>` - Tabbed content
- `<Steps>` - Numbered step lists
- `<FileTree>` - Directory trees
- `<Badge>` - Status badges

Example:

```mdx
import { Card, CardGrid } from '@astrojs/starlight/components';

<CardGrid>
  <Card title="Getting Started" icon="rocket">
    Install and run locally.
  </Card>
  <Card title="Deployment" icon="seti:terraform">
    Deploy to production.
  </Card>
</CardGrid>
```

## Writing Guidelines

1. **Audience-first**: Write for the specific audience (end-user, admin, or developer)
2. **Action-oriented**: Start with verbs ("Click", "Run", "Configure")
3. **Code examples**: Include copy-paste ready commands
4. **Screenshots**: Update any screenshot that depicts a changed control or step in the guide
5. **Cross-links**: Link from the site root with a trailing slash (`/end-users/budgets/`)
6. **Length**: A page under `end-users/` has at most 800 words, sentences of 12 words or less on average, and no sentence over 25 words
7. **Words**: Explain a money or technical term at its first use on the page
8. **Moved pages**: Add both forms of the old address to `public/_redirects`

## Testing Checklist

Before deploying changes:

- [ ] Site builds without errors (`bun run build`)
- [ ] For navigation changes, open the built page and verify the expected sidebar route
- [ ] All internal links work
- [ ] Pictures load in the built site
- [ ] Mobile navigation works

## Related Documentation

- Starlight docs: https://starlight.astro.build/
- Root README: `../../README.md`
- Marketing site: `../site/`
