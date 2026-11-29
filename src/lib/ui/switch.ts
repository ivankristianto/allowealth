// A checkbox drawn as a switch. Pair it with role="switch".
const switchBase =
  'relative shrink-0 cursor-pointer appearance-none rounded-full border border-base-content/20 bg-base-100 transition-colors before:absolute before:rounded-full before:bg-base-content/50 before:transition-[translate,background-color] checked:border-accent checked:before:bg-accent disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2';

export const switchClass = `${switchBase} h-6 w-10 before:top-0.5 before:left-0.5 before:size-[1.125rem] checked:before:translate-x-4`;
export const switchSmClass = `${switchBase} h-5 w-8 before:top-0.5 before:left-0.5 before:size-3.5 checked:before:translate-x-3`;
