import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { initAppInstall } from './app-install.client';

test('Settings hides install help when iOS reports an installed web app', () => {
  const testWindow = new Window({ url: 'http://localhost/settings' });
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');

  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: testWindow });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: testWindow.document,
    });
    Object.defineProperty(testWindow.navigator, 'standalone', { value: true });
    testWindow.document.body.innerHTML = `
      <section data-install-help>
        <div data-native-install hidden></div>
      </section>
    `;

    initAppInstall();

    expect(testWindow.document.querySelector('[data-install-help]')?.hasAttribute('hidden')).toBe(
      true
    );
  } finally {
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor);
    else Reflect.deleteProperty(globalThis, 'window');
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor);
    else Reflect.deleteProperty(globalThis, 'document');
    testWindow.close();
  }
});
