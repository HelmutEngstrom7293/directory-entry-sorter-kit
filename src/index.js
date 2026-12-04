// Public entry point. Re-exporting from core keeps a single implementation
// file and makes the public surface explicit and easy to audit.
export {
  EntryKind,
  sortDirectoryEntries,
  readSortedDirectory,
  compareByName,
  compareBySize,
  compareByMtime,
} from './core.js';
