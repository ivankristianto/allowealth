/** Key of a classification-check row kept as it is: the row and the classification it kept. */
export function classificationReviewKey(kind: 'category' | 'account', id: string): string {
  return kind === 'category' ? `category:${id}:consumption` : `account:${id}:other`;
}
