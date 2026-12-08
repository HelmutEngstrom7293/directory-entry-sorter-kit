# directory-entry-sorter-kit

Reads a directory with `readdir(..., { withFileTypes: true })` and returns a typed,
sorted array of entries by name, size, or modification time.

```js
import { readSortedDirectory, EntryKind } from 'directory-entry-sorter-kit';

const entries = await readSortedDirectory('./src', { by: 'name', order: 'asc' });
for (const e of entries) {
  console.log(e.name, e.kind, e.size, e.mtimeMs);
}
// e.kind is one of EntryKind.FILE, EntryKind.DIRECTORY, EntryKind.SYMLINK, EntryKind.OTHER
```

The pure half is also exported, for entries you already have:

```js
import { sortDirectoryEntries } from 'directory-entry-sorter-kit';

const myEntries = [
  { name: 'b.txt', kind: 'file', size: 10, mtimeMs: 20 },
  { name: 'a.txt', kind: 'file', size: 5, mtimeMs: 10 },
];
const sorted = sortDirectoryEntries(myEntries, { by: 'size', order: 'desc' });
// sorted.map((e) => e.name) === ['b.txt', 'a.txt']
```

## Why this exists

`fs.readdir` gives you a `Dirent` array in whatever order the filesystem hands
back, and `Array.prototype.sort` mutates in place. Sorting a listing therefore
means either mutating a caller's array or writing the same copy-then-sort dance
at every call site. This library bundles that dance once and adds a stable
tie-breaker (name) to the size and mtime comparators, so the output is
deterministic on platforms where readdir order is not.

The trade-off: `size` and `mtimeMs` are only populated when you ask to sort by
them. Name sorting costs one syscall per directory; size and mtime sorting cost
one `stat` per entry. Entries that disappear mid-listing (a concurrent delete)
are skipped rather than throwing, because a listing racing with a delete is a
normal condition.

## The awkward edge

Symlinks are reported as `EntryKind.SYMLINK` and are not followed. Following
them would require a `stat` per entry and would make the sort depend on the
target's metadata, which can change between listing and sorting. If you need
the target's size, resolve the link yourself before calling
`sortDirectoryEntries`.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

