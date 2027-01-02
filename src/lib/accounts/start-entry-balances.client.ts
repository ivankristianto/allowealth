import { watchForms } from './entry-balances.client';

watchForms();
document.addEventListener('astro:page-load', watchForms);
