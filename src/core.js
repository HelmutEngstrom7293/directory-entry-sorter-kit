import { readdir } from 'node:fs/promises';

/**
 * The kind of a directory entry. We keep this as a frozen object of string
 * constants rather than a TS enum so the module stays plain ESM JavaScript
 * with no build step; the values double as the `Dirent` predicate names.
 */
export const EntryKind = Object.freeze({
  FILE: 'file',
  DIRECTORY: 'directory',
  SYMLINK: 'symlink',
  OTHER: 'other',
});

/**
 * Classify a Dirent. `withFileTypes` gives us synchronous predicates, so we
 * never need a second stat call for the common cases. Symlinks are reported
 * as symlinks rather than followed: following them would require a stat per
 * entry and would make sorting depend on the target's mutable metadata.
 */
function classify(dirent) {
  if (dirent.isFile()) return EntryKind.FILE;
  if (dirent.isDirectory()) return EntryKind.DIRECTORY;
  if (dirent.isSymbolicLink()) return EntryKind.SYMLINK;
  return EntryKind.OTHER;
}

/**
 * Comparator factory for name ordering. We use `localeCompare` with the
 * numeric option so that "file2" sorts before "file10", which is what people
 * expect from a file listing. The `undefined` locale means "use the runtime
 * default"; tests pin behaviour by passing an explicit `sensitivity` rather
 * than relying on a particular locale.
 */
export function compareByName(a, b) {
  return a.name.localeCompare(b.name, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Size comparator. Ascending order, larger last. Ties fall back to name so the
 * result is stable and deterministic across platforms whose readdir order is
 * unspecified.
 */
export function compareBySize(a, b) {
  if (a.size !== b.size) return a.size - b.size;
  return compareByName(a, b);
}

/**
 * Modification-time comparator, oldest first. Ties fall back to name for the
 * same stability reason as compareBySize.
 */
export function compareByMtime(a, b) {
  if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs - b.mtimeMs;
  return compareByName(a, b);
}

const COMPARATORS = Object.freeze({
  name: compareByName,
  size: compareBySize,
  mtime: compareByMtime,
});

/**
 * Sort an already-fetched array of entries. This is the pure half of the
 * library: it takes no filesystem handle and performs no I/O, which makes it
 * trivial to test and to reuse on entries obtained some other way.
 *
 * `order` is 'asc' or 'desc'. Descending is implemented by negating the
 * comparator result rather than reversing the array, so that the name
 * tie-breaker inside compareBySize/compareByMtime keeps pointing the same way
 * as the primary key.
 */
export function sortDirectoryEntries(entries, { by = 'name', order = 'asc' } = {}) {
  const comparator = COMPARATORS[by];
  if (!comparator) {
    throw new TypeError(`unknown sort key: ${String(by)}`);
  }
  if (order !== 'asc' && order !== 'desc') {
    throw new TypeError(`unknown sort order: ${String(order)}`);
  }
  const sign = order === 'desc' ? -1 : 1;
  // Copy first: callers should not have to know that Array.prototype.sort
  // mutates in place, and the input may be a frozen array they own.
  return entries.slice().sort((a, b) => sign * comparator(a, b));
}

/**
 * Read a directory and return a sorted, typed array of entries.
 *
 * We deliberately use `readdir(dir, { withFileTypes: true })` and then a
 * single `stat` per entry only when the caller asks for size or mtime. Name
 * sorting therefore costs exactly one syscall per directory. Entries whose
 * stat fails (for example a file removed between readdir and stat) are dropped
 * rather than throwing, because a listing that races with a concurrent delete
 * is a normal condition, not an error.
 *
 * `options.by` selects the sort key; `options.order` selects the direction.
 * The returned objects are plain data: `{ name, kind, size, mtimeMs }`.
 * `size` and `mtimeMs` are `null` when the key was not requested, so callers
 * can tell "not fetched" apart from a genuine zero.
 */
export async function readSortedDirectory(dir, { by = 'name', order = 'asc' } = {}) {
  const dirents = await readdir(dir, { withFileTypes: true });
  const needStat = by === 'size' || by === 'mtime';

  const entries = [];
  for (const dirent of dirents) {
    const base = {
      name: dirent.name,
      kind: classify(dirent),
      size: null,
      mtimeMs: null,
    };
    if (needStat) {
      let stats;
      try {
        // `dirent.parentPath` is not universally available, so we join with
        // the directory argument the caller gave us.
        stats = await import('node:fs/promises').then((fs) =>
          fs.stat(joinPath(dir, dirent.name)),
        );
      } catch {
        continue;
      }
      base.size = stats.size;
      base.mtimeMs = stats.mtimeMs;
    }
    entries.push(base);
  }

  return sortDirectoryEntries(entries, { by, order });
}

/**
 * Minimal POSIX/Windows-safe join. We avoid `node:path` here only to keep the
 * import graph tiny; the behaviour matches `path.join` for the inputs this
 * library accepts (a directory plus a single entry name).
 */
function joinPath(dir, name) {
  if (dir.endsWith('/') || dir.endsWith('\\')) return dir + name;
  return dir + '/' + name;
}
