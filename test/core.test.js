import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  EntryKind,
  sortDirectoryEntries,
  readSortedDirectory,
  compareByName,
  compareBySize,
  compareByMtime,
} from '../src/index.js';

function entry(name, { kind = EntryKind.FILE, size = null, mtimeMs = null } = {}) {
  return { name, kind, size, mtimeMs };
}

test('sortDirectoryEntries sorts by name numerically', () => {
  const input = [entry('file10'), entry('file2'), entry('file1')];
  const out = sortDirectoryEntries(input);
  assert.deepEqual(out.map((e) => e.name), ['file1', 'file2', 'file10']);
});

test('sortDirectoryEntries does not mutate its input', () => {
  const input = [entry('b'), entry('a')];
  const copy = input.slice();
  sortDirectoryEntries(input);
  assert.deepEqual(input, copy);
});

test('sortDirectoryEntries desc reverses the primary key', () => {
  const input = [entry('a', { size: 1 }), entry('b', { size: 2 }), entry('c', { size: 3 })];
  const out = sortDirectoryEntries(input, { by: 'size', order: 'desc' });
  assert.deepEqual(out.map((e) => e.name), ['c', 'b', 'a']);
});

test('sortDirectoryEntries ties are broken by name', () => {
  const input = [entry('c', { size: 5 }), entry('a', { size: 5 }), entry('b', { size: 5 })];
  const out = sortDirectoryEntries(input, { by: 'size' });
  assert.deepEqual(out.map((e) => e.name), ['a', 'b', 'c']);
});

test('sortDirectoryEntries rejects unknown sort keys', () => {
  assert.throws(() => sortDirectoryEntries([], { by: 'nope' }), TypeError);
  assert.throws(() => sortDirectoryEntries([], { order: 'sideways' }), TypeError);
});

test('compareByName is numeric-aware', () => {
  assert.ok(compareByName({ name: 'a2' }, { name: 'a10' }) < 0);
});

test('compareByMtime orders oldest first and ties by name', () => {
  const a = { name: 'z', mtimeMs: 10 };
  const b = { name: 'a', mtimeMs: 10 };
  const c = { name: 'm', mtimeMs: 20 };
  assert.ok(compareByMtime(a, c) < 0);
  assert.ok(compareByMtime(a, b) > 0);
});

test('readSortedDirectory reads and classifies entries', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'desk-'));
  try {
    await writeFile(join(dir, 'b.txt'), 'x');
    await writeFile(join(dir, 'a.txt'), 'yy');
    await mkdir(join(dir, 'sub'));
    await symlink('a.txt', join(dir, 'link'));

    const out = await readSortedDirectory(dir, { by: 'name' });
    assert.deepEqual(out.map((e) => e.name), ['a.txt', 'b.txt', 'link', 'sub']);
    const byName = Object.fromEntries(out.map((e) => [e.name, e.kind]));
    assert.equal(byName['a.txt'], EntryKind.FILE);
    assert.equal(byName['sub'], EntryKind.DIRECTORY);
    assert.equal(byName['link'], EntryKind.SYMLINK);
    // size is not fetched for name sorting
    assert.equal(out[0].size, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readSortedDirectory fetches sizes when sorting by size', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'desk-'));
  try {
    await writeFile(join(dir, 'big.txt'), 'xxxxx');
    await writeFile(join(dir, 'small.txt'), 'x');
    const out = await readSortedDirectory(dir, { by: 'size' });
    assert.deepEqual(out.map((e) => e.name), ['small.txt', 'big.txt']);
    assert.equal(out[0].size, 1);
    assert.equal(out[1].size, 5);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readSortedDirectory fetches mtime when sorting by mtime', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'desk-'));
  try {
    await writeFile(join(dir, 'one.txt'), 'x');
    await writeFile(join(dir, 'two.txt'), 'y');
    const out = await readSortedDirectory(dir, { by: 'mtime' });
    assert.equal(out.length, 2);
    for (const e of out) {
      assert.equal(typeof e.mtimeMs, 'number');
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
