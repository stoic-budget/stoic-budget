/**
 * A name as the starting term of a picture search: cut to the 100 characters the
 * search accepts, without leaving half of an emoji at the cut.
 */
export function imageSearchTerm(name: string): string {
  return name
    .trim()
    .slice(0, 100)
    .replace(/[\uD800-\uDBFF]$/, '');
}
