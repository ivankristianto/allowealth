/**
 * Closes `dialog[data-backdrop-close]` when the user clicks its ::backdrop.
 * The click target is the dialog itself only outside its content wrapper.
 */

export function isBackdropTarget(target: EventTarget | null): target is HTMLDialogElement {
  return (
    target instanceof HTMLDialogElement && target.open && target.hasAttribute('data-backdrop-close')
  );
}

let pressedOnBackdrop = false;
let initialized = false;

/** Registers document listeners once; they outlive Astro's page swaps. */
export function initDialogBackdropClose(): void {
  if (initialized) return;
  initialized = true;

  // A press that starts inside the dialog and ends outside it (text selection) must not close it.
  document.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = isBackdropTarget(event.target);
  });

  document.addEventListener('click', (event) => {
    if (pressedOnBackdrop && isBackdropTarget(event.target)) event.target.close();
    pressedOnBackdrop = false;
  });
}
