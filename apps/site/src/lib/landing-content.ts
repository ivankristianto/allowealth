import type { ImageMetadata } from 'astro';
import {
  CalendarClock,
  CloudOff,
  CodeXml,
  Coins,
  Database,
  FileDown,
  KeyRound,
  Landmark,
  ScanFace,
  SlidersHorizontal,
} from '@lucide/astro';
import appPasswordPhone from '@/assets/screenshots/app-password-phone.webp';
import budgetDesktop from '@/assets/screenshots/budget-desktop.webp';
import budgetPhone from '@/assets/screenshots/budget-phone.webp';
import fireDesktop from '@/assets/screenshots/fire-desktop.webp';
import firePhone from '@/assets/screenshots/fire-phone.webp';
import offlinePhone from '@/assets/screenshots/offline-phone.webp';
import reportsPhone from '@/assets/screenshots/reports-phone.webp';
import scheduleDesktop from '@/assets/screenshots/schedule-desktop.webp';
import schedulePhone from '@/assets/screenshots/schedule-phone.webp';

export interface NavLink {
  label: string;
  href: string;
}

export interface Screen {
  phone: ImageMetadata;
  desktop?: ImageMetadata;
  alt: string;
}

export interface Point {
  icon: typeof Database;
  title: string;
  text: string;
}

export interface Feature {
  title: string;
  paragraphs: string[];
  points?: Point[];
  note?: string;
  screen: Screen;
}

export interface FaqItem {
  question: string;
  answer: string;
}

const DEMO_URL = 'https://preview.allowealth.io';
const DOCS_URL = 'https://docs.allowealth.io';
const SELF_HOST_URL = 'https://docs.allowealth.io/self-host';
const REPOSITORY_URL = 'https://github.com/ivankristianto/allowealth';

const HOSTED_OFFER =
  "We do offer a hosted version for a small monthly fee if you'd rather we handle the technical stuff.";

export const brandName = 'allowealth';

export const siteDescription =
  "See your household's spending, bills, accounts and investments in one place. Host it on your own server, or use the hosted version.";

export const navLinks: NavLink[] = [
  { label: 'Features', href: '/#features' },
  { label: 'Demo', href: DEMO_URL },
  { label: 'Documentation', href: DOCS_URL },
  { label: 'GitHub', href: REPOSITORY_URL },
];

export const footerLinks: NavLink[] = [
  { label: 'Documentation', href: DOCS_URL },
  { label: 'Self-host guide', href: SELF_HOST_URL },
  { label: 'Report an issue', href: `${REPOSITORY_URL}/issues` },
  { label: 'Terms', href: '/terms' },
  { label: 'Privacy', href: '/privacy' },
];

export const hero = {
  question: 'Where did all the money go?',
  answer: 'Now you know.',
  description:
    'Allowealth is a money app for one household. See spending, bills, accounts and investments in one place.',
  demo: { label: 'Open the demo', href: DEMO_URL },
  selfHost: { label: 'Run it yourself', href: SELF_HOST_URL },
  demoSignIn: [
    { label: 'Demo email', value: 'demo@example.com' },
    { label: 'Demo password', value: 'demo123456789' },
  ],
  demoNote: 'A sample family. The demo resets every day.',
  screen: {
    phone: reportsPhone,
    alt: 'The Reports page for November 2026 in the demo: net, income and spending for the month, and three categories that keep rising.',
  } satisfies Screen,
};

export const wideFeatures: Feature[] = [
  {
    title: 'This month against your plan',
    paragraphs: [
      'Set a limit for each category. The Budget page shows what is left and what went over. Everyone you invite sees the same numbers.',
    ],
    points: [
      {
        icon: CalendarClock,
        title: 'Bills wait for your yes.',
        text: 'Confirm or skip each recurring bill when it is due. The Dashboard also shows card bills to pay.',
      },
      {
        icon: Landmark,
        title: 'Accounts and debts together.',
        text: 'Net worth, balance history and transfers between accounts.',
      },
      {
        icon: Coins,
        title: 'Two currencies side by side.',
        text: 'Pick two of twelve, and exchange between them.',
      },
    ],
    screen: {
      phone: budgetPhone,
      desktop: budgetDesktop,
      alt: 'The Budget page for December 2026 in the demo: 73% of the budget used, two categories over their limit and the rest within it.',
    },
  },
  {
    title: 'The year ahead, month by month',
    paragraphs: [
      "See what each bond and deposit should pay you, next to what arrived. Bills and installments get the same view, so a heavy month doesn't surprise you.",
    ],
    screen: {
      phone: schedulePhone,
      desktop: scheduleDesktop,
      alt: 'The Schedule page for 2027 in the demo, with the amount planned for each of the twelve months.',
    },
  },
  {
    title: 'When could work become optional?',
    paragraphs: [
      'FIRE means having enough invested to stop working. The report shows your savings rate, how long your cash would last and how far away you are.',
      'Then try a choice: keep saving, stop saving early, or go part-time. The sums use your own records. They are not financial advice.',
    ],
    screen: {
      phone: firePhone,
      desktop: fireDesktop,
      alt: 'The FIRE report in the demo: a chart of the projected portfolio, well below the amount needed to stop work.',
    },
  },
];

export const phoneFeatures: Feature[] = [
  {
    title: 'On your phone, even without internet',
    paragraphs: [
      'Add Allowealth to your home screen from the browser. There is nothing to download from a store.',
    ],
    points: [
      {
        icon: ScanFace,
        title: 'Locks itself.',
        text: 'Turn on App Lock and it closes after 10 minutes without use. Open it with your face, fingerprint or device PIN.',
      },
      {
        icon: CloudOff,
        title: 'Reads offline.',
        text: 'Save a copy of your main pages before a trip. It is encrypted with its own password, read-only, and deletes itself after 7 days.',
      },
    ],
    screen: {
      phone: offlinePhone,
      alt: 'The Dashboard opened without internet in the demo. A line at the top says it is an offline copy and when it was saved.',
    },
  },
  {
    title: 'Let an AI assistant help, within limits',
    paragraphs: [
      'Connect Claude or another app that speaks MCP, and choose what it may read or change. Nothing is connected until you do it.',
    ],
    points: [
      {
        icon: KeyRound,
        title: 'App passwords for scripts and agents.',
        text: 'Read only, read and write, or each permission one by one.',
      },
      {
        icon: SlidersHorizontal,
        title: 'Limits on what an app password changes.',
        text: 'Only some categories, or only entries it made itself. Set an end date, or revoke it at any time.',
      },
    ],
    note: 'What an assistant reads goes to the company that runs it.',
    screen: {
      phone: appPasswordPhone,
      alt: 'The form for a new app password in the demo, with access, limits and an end date.',
    },
  },
];

export const hosting = {
  title: 'Run it yourself, or let us host it',
  own: {
    title: 'On your own server',
    description: 'Allowealth runs in Docker on a machine you choose.',
    points: [
      {
        icon: Database,
        title: 'One database file.',
        text: 'Your records are in one SQLite file on your server.',
      },
      {
        icon: FileDown,
        title: 'Take it with you.',
        text: 'Export your transactions to CSV.',
      },
      {
        icon: CodeXml,
        title: 'Read the code.',
        text: 'It is public on GitHub.',
      },
    ] satisfies Point[],
    needs:
      'You need Docker, a web address with HTTPS, and your own keys for Google sign-in and Cloudflare Turnstile.',
    guide: { label: 'Read the self-host guide', href: SELF_HOST_URL },
  },
  hosted: { title: 'Hosted by us', description: HOSTED_OFFER },
};

export const faqItems: FaqItem[] = [
  {
    question: 'What does it cost?',
    answer: `If you run it yourself, you pay for your own server, not us. ${HOSTED_OFFER}`,
  },
  {
    question: 'Does it connect to my bank?',
    answer: 'No. You type entries in, or import them from a CSV file that follows our template.',
  },
  {
    question: 'Is it only for couples and families?',
    answer:
      'It is made for one household that shares its money, and it works for one person too. It does not work out who owes whom.',
  },
  {
    question: 'Is my data encrypted?',
    answer:
      'The app encrypts sign-in secrets, such as your two-step verification secret, and the offline copy. It does not encrypt the rest of the database. If you host it yourself, protect your server and its backups.',
  },
  {
    question: 'Which currencies can I use?',
    answer:
      'IDR, USD, SGD, PHP, EUR, GBP, MYR, THB, JPY, AUD, KRW and INR. Each household uses one or two of them. Choose with care: they are fixed once you add an account, a budget or a transaction.',
  },
];
