import { PREVIOUS_RELEASE } from './check-target';
import { exceptionsFor } from './exceptions';

export default function announceExceptions(): void {
  for (const entry of exceptionsFor(PREVIOUS_RELEASE)) {
    const where =
      entry.breaks === 'page'
        ? `${entry.page} (${entry.database})`
        : entry.breaks === 'schema'
          ? entry.change
          : entry.breaks;
    console.warn(
      `::warning title=${PREVIOUS_RELEASE} breaks: ${where}::` +
        `${entry.reason} Stop the old container before the new one starts. ${entry.pullRequest}`
    );
  }
}
