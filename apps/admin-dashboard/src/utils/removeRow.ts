/**
 * Takes a row out of a list at once; the returned function puts it back where
 * it was (before the same neighbour) if the server refuses the delete.
 */
export function removeRow<T extends { id: unknown }>(
  list: T[],
  id: T["id"],
): () => void {
  const index = list.findIndex((row) => row.id === id);
  if (index < 0) return () => {};
  const nextId = list[index + 1]?.id;
  const [row] = list.splice(index, 1);
  return () => {
    if (list.some((other) => other.id === id)) return;
    const next = list.findIndex((other) => other.id === nextId);
    list.splice(next < 0 ? list.length : next, 0, row);
  };
}
