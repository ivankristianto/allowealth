import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://docs.allowealth.io',
  output: 'static',
  integrations: [
    starlight({
      title: 'Allowealth Docs',
      description: 'User and developer documentation for Allowealth.',
      logo: {
        src: './public/favicon.svg',
        alt: 'Allowealth',
      },
      favicon: '/favicon.svg',
      customCss: ['./src/styles/brand.css'],
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/ivankristianto/allowealth' },
      ],
      components: {
        SocialIcons: './src/components/SocialIcons.astro',
      },
      sidebar: [
        { slug: 'getting-started' },
        { slug: 'self-host' },
        { slug: 'core-concepts' },
        {
          label: 'Guides: End Users',
          items: [
            { slug: 'end-users/onboarding' },
            { slug: 'end-users/daily-workflow' },
            { slug: 'end-users/navigation-overview' },
            { slug: 'end-users/dashboard' },
            { slug: 'end-users/transactions' },
            { slug: 'end-users/budgets' },
            { slug: 'end-users/accounts' },
            { slug: 'end-users/reports' },
            { slug: 'end-users/forecast' },
            { slug: 'end-users/schedule' },
            { slug: 'end-users/calculators' },
            { slug: 'end-users/settings' },
            { slug: 'end-users/profile-security' },
          ],
        },
        {
          label: 'Guides: Admins',
          items: [{ slug: 'admins/onboarding' }, { slug: 'admins/deployment-guide' }],
        },
        {
          label: 'Guides: Developers',
          items: [
            { slug: 'developers/setup-and-deployment' },
            { slug: 'developers/feature-workflow' },
            { slug: 'developers/database-migrations' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { slug: 'reference/commands' },
            { slug: 'reference/cli' },
            { slug: 'reference/api-overview' },
            { slug: 'reference/ai-agent-rest' },
            { slug: 'reference/architecture' },
          ],
        },
        { slug: 'changelog' },
      ],
    }),
    sitemap(),
  ],
});
