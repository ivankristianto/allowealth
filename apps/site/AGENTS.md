# Allowealth Marketing Site - Agent Instructions

## Overview

This is the static marketing site for Allowealth, deployed to Cloudflare Pages at `allowealth.io`. It is a completely separate deployment surface from the main application (self-hosted on Bun) and the docs site (`apps/docs`).

## Tech Stack

| Category   | Technology                   |
| ---------- | ---------------------------- |
| Framework  | Astro 7.x (static output)    |
| Styling    | Tailwind CSS v4 (own tokens) |
| Icons      | @lucide/astro                |
| Fonts      | Astro Fonts API (Inter)      |
| Animations | CSS (no animation library)   |
| Deployment | Cloudflare Pages             |

## Project Structure

```
apps/site/
├── src/
│   ├── components/        # Reusable components
│   │   ├── atoms/         # Basic UI elements
│   │   ├── layouts/       # Header and footer
│   │   └── molecules/     # Landing sections
│   ├── layouts/           # Page layouts
│   │   ├── BaseLayout.astro      # Base HTML structure
│   │   └── PublicLayout.astro    # Marketing page wrapper
│   ├── lib/               # Utilities
│   ├── pages/             # File-based routes
│   │   ├── index.astro    # Landing page
│   │   ├── privacy.astro  # Privacy policy
│   │   └── terms.astro    # Terms of service
│   └── styles/            # Global styles
├── public/                # Static assets
├── astro.config.mjs       # Astro configuration
├── wrangler.toml          # Cloudflare Pages config
└── package.json           # Dependencies
```

## Key Design Principles

1. **Static Only**: This is a purely static marketing site. No server-side rendering, no API routes, no database access.

2. **Design System Alignment**: Uses the app's token names (`bg-surface`, `text-ink`, `button-accent`; see the root `DESIGN.md`) so both look the same.

3. **External Links**: All "Sign In" / "Get Started" links point to `PUBLIC_APP_URL` (configured in Cloudflare Pages environment).

4. **Performance**: If a change adds JavaScript to the landing page, compare the built client assets before and after and record the size difference.

5. **Platform First**: Prefer native HTML/CSS over client JavaScript — `<details name>` for accordions, `popover`/`popovertarget` for menus, scroll-driven animations for reveals, `@starting-style` for entry transitions. Content must be visible and usable without JavaScript; never hide content with `opacity-0` waiting for a script.

**Browser Support:** Baseline Widely available features are used freely. Newly/limited-availability features are allowed only as progressive enhancement: they must degrade to working, unanimated UI (e.g. instant accordion toggle, no reveal animation). No polyfills.

## Environment Variables

Set these in Cloudflare Pages dashboard (Settings > Environment variables):

| Variable         | Purpose                          | Example                         |
| ---------------- | -------------------------------- | ------------------------------- |
| `PUBLIC_APP_URL` | URL of the actual Allowealth app | `https://preview.allowealth.io` |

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
# 1. Build the site
bun run build

# 2. Deploy using wrangler
bunx wrangler pages deploy
```

### Automatic Deployment (GitHub Actions)

The site deploys automatically on pushes to `main` that affect `apps/site/**`:

- Workflow: `.github/workflows/deploy-site.yml`
- Trigger: Push to `main` branch with changes in `apps/site/**`

### First-Time Setup (Cloudflare Pages)

1. **Create Pages project** in Cloudflare Dashboard:
   - Project name: `allowealth-site`
   - Production branch: `main`

2. **Configure build settings**:
   - Build command: `bun run build`
   - Build output directory: `dist`
   - Root directory: `apps/site`

3. **Set environment variables**:
   - `PUBLIC_APP_URL`: URL of your deployed app

4. **Add custom domain**:
   - Add `allowealth.io` as a custom domain
   - Configure DNS to point to Cloudflare Pages

## Component Patterns

### Adding a New Section

```astro
<section class="landing-section">
  <h2 class="section-title">Section title</h2>
  <p class="mt-4 max-w-prose">Text</p>
</section>
```

### Adding an app picture

Copy lives in `src/lib/landing-content.ts`. Take the picture from a local build with the demo seed (`bun run db:seed`), at 2x, and save it as WebP in `src/assets/screenshots/`. Render it with `AppScreen.astro`, which writes the AVIF sizes. Passing result: the picture shows only demo data, and its alternative text describes what is in it.

### Using Icons

```astro
---
import { IconName } from '@lucide/astro';
---

<IconName size={24} class="text-primary" />
```

## Testing Checklist

Before deploying changes:

- [ ] Site builds without errors (`bun run build`)
- [ ] All links work correctly
- [ ] Mobile responsiveness verified
- [ ] "Sign In" link points to correct app URL
- [ ] Privacy and Terms pages render correctly

## Related Documentation

- Root README: `../../README.md`
- [Documentation site](../docs/)
- Design system: `../../design-system/`
