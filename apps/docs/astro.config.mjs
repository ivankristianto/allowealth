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
        {
          label: 'Start here',
          items: [
            { slug: 'end-users/onboarding' },
            { slug: 'end-users/navigation-overview' },
            { slug: 'changelog' },
          ],
        },
        {
          label: 'Every day',
          items: [
            { slug: 'end-users/dashboard' },
            { slug: 'end-users/transactions' },
            { slug: 'end-users/accounts' },
            { slug: 'end-users/credit-cards-and-transfers' },
            { slug: 'end-users/transfers' },
            { slug: 'end-users/recurring' },
            { slug: 'end-users/recurring-forecast' },
            { slug: 'end-users/budgets' },
          ],
        },
        {
          label: 'Look ahead',
          items: [
            { slug: 'end-users/reports' },
            { slug: 'end-users/fire' },
            { slug: 'end-users/deposits-and-bonds' },
            { slug: 'end-users/schedule' },
            { slug: 'end-users/forecast' },
            { slug: 'end-users/calculators' },
          ],
        },
        {
          label: 'Your account',
          items: [
            { slug: 'end-users/profile-security' },
            { slug: 'end-users/on-your-phone' },
            { slug: 'end-users/connect-an-ai-agent' },
            { slug: 'end-users/settings' },
          ],
        },
        {
          label: 'Run your own',
          collapsed: true,
          items: [
            { slug: 'self-host' },
            { slug: 'self-host-details' },
            { slug: 'self-host-events' },
          ],
        },
        {
          label: 'Developers',
          collapsed: true,
          items: [
            { slug: 'getting-started' },
            { slug: 'developers/setup-and-deployment' },
            { slug: 'developers/feature-workflow' },
            { slug: 'developers/database-migrations' },
            { slug: 'developers/database-management' },
            { slug: 'reference/commands' },
            { slug: 'reference/api-overview' },
            { slug: 'reference/ai-agent-rest' },
            { slug: 'admins/deployment-guide' },
          ],
        },
      ],
    }),
    sitemap(),
  ],
});
