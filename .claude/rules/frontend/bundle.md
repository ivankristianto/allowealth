---
paths:
  - 'src/**/*.ts'
  - 'src/**/*.astro'
  - 'astro.config.ts'
---

# Bundle Performance

## Rules

- ✅ **Use specific imports** - Import only what you need
- ✅ **Type-only imports for server libraries** - Prevent bundling server code in client
- ❌ **Use barrel exports** (`@/lib/utils`) - imports everything, breaks tree-shaking
- ✅ **Keep chunk groups in `codeSplitting.groups`** - see Code Splitting below

## Import Patterns

### Specific Imports

```typescript
// ✅ Correct: Specific path
import { formatCurrency } from '@/lib/utils/client';
import { animate } from 'motion/mini';

// ❌ Wrong: Barrel export
import { formatCurrency } from '@/lib/utils'; // Imports everything
```

### Type-Only Imports

```typescript
// ✅ Correct: Type-only import (won't be bundled in client)
import type { AuthUser } from '@/lib/auth/types';

// ❌ Wrong: Runtime import in client code
import { auth } from '@/lib/auth/server'; // Bundles server code
```

## Chart.js Setup

```typescript
// ✅ Correct: Tree-shaken setup
import { Chart } from '@/lib/chart-setup';

// ❌ Wrong: Auto-imports everything
import { Chart } from 'chart.js/auto'; // +100KB
```

**Pattern**: Use `@/lib/chart-setup` which registers only needed components.

## Code Splitting

Astro 7 builds on Vite 8, which uses Rolldown instead of Rollup. Chunk groups live in
`build.rolldownOptions.output.codeSplitting.groups` (`rollupOptions` is a deprecated alias):

```typescript
// astro.config.ts
export default defineConfig({
  vite: {
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'chartjs', test: /node_modules[\\/]chart\.js/ },
              { name: 'motion', test: /node_modules[\\/](motion|framer-motion)/ },
            ],
          },
        },
      },
    },
  },
});
```

**Rules:**

- ✅ **Use `codeSplitting.groups`** with a `test` regex per chunk
- ❌ **Use object-form `manualChunks`** - Rolldown dropped it. The function form still works, but keep chunk rules in `groups` so they live in one place
- ✅ **Rely on `includeDependenciesRecursively`** - it defaults to `true`, so a group also takes the modules its matches import (e.g. `@kurkle/color` lands in `chartjs` without being matched)
- ✅ **Verify chunk contents after changing a group** - check `dist/stats.html` or the `dist/client/_astro/*.js` files, not just the total size

## Checking Bundle Size

The [verify skill](../../skills/verify/SKILL.md) runs `scripts/analyze-bundle.ts` on the production build. After a client or dependency change, require the analyzer to exit 0. It fails if any page loads more than 250 KiB of gzipped JavaScript on first paint. Check `dist/client/_astro/` and the analyzer report to trace over-budget chunks.

## Common Issues

### Large Dependencies

```typescript
// Problem: Large library bundled in client
import { someUtil } from 'large-server-library';

// Solution 1: Type-only if possible
import type { SomeType } from 'large-server-library';

// Solution 2: Move to server-side
// Use in API routes or Astro component frontmatter, not client scripts

// Solution 3: Find lighter alternative
// Replace with smaller client-friendly library
```

### Unused Imports

```typescript
// ❌ Wrong: Imports unused utilities
import { formatCurrency, formatDate, formatNumber } from '@/lib/formatting';
// Only using formatCurrency

// ✅ Correct: Import only what's used
import { formatCurrency } from '@/lib/formatting';
```

### Duplicate Dependencies

```bash
# Check for duplicate versions
bun pm ls chart.js

# If duplicates found, dedupe
bun dedupe
```

## Verification Checklist

Before committing dependency changes:

- [ ] Record the result of the bundle check above.
- [ ] For a change that affects page load, record measurements for the affected routes.
