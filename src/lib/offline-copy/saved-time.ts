const DATE_PARTS = { day: 'numeric', month: 'short' } as const;

const savedTimeFormat = new Intl.DateTimeFormat('en-GB', {
  ...DATE_PARTS,
  hour: '2-digit',
  minute: '2-digit',
});
const savedDayFormat = new Intl.DateTimeFormat('en-GB', DATE_PARTS);

export const formatSavedTime = (time: number) => savedTimeFormat.format(time);
export const formatSavedDay = (time: number) => savedDayFormat.format(time);
