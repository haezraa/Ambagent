/**
 * Pure helpers for the right-hand File Explorer.
 *
 * The tree is loaded one folder at a time (`/api/fs/tree?dir=...`), so these
 * functions only ever deal with the levels that have already been fetched:
 * `dirs` maps a relative folder path ('' = root) to its entries.
 */

/** Folders A–Z first, then files A–Z. */
export function sortEntries(entries = []) {
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

/** A folder stays visible while the filter matches anything inside it. */
function matchesFilter(entry, dirs, q) {
  if (entry.name.toLowerCase().includes(q) || entry.path.toLowerCase().includes(q)) return true;
  return entry.type === 'dir' && (dirs[entry.path] || []).some((child) => matchesFilter(child, dirs, q));
}

/**
 * Flatten the fetched folders into the rows the tree renders: a folder's
 * children sit right under it, but only while it is expanded.
 *
 * @returns {Array<{name,path,type,size,depth,open,loaded}>}
 */
export function flattenTree(dirs = {}, expanded = new Set(), filter = '') {
  const q = filter.trim().toLowerCase();
  const rows = [];

  const walk = (dir) => {
    for (const entry of sortEntries(dirs[dir] || [])) {
      if (q && !matchesFilter(entry, dirs, q)) continue;
      const isDir = entry.type === 'dir';
      // While filtering, a folder that has already been fetched opens by itself
      // so its matches are visible without clicking through the tree.
      const open = isDir && (expanded.has(entry.path) || (!!q && !!dirs[entry.path]));
      rows.push({
        ...entry,
        depth: entry.path.split('/').length - 1,
        open,
        loaded: isDir && Array.isArray(dirs[entry.path]),
      });
      if (open) walk(entry.path);
    }
  };

  walk('');
  return rows;
}

/** Folders above a file: `src/app/x.js` → `['src', 'src/app']`. */
export function ancestorDirs(filePath = '') {
  const parts = filePath.split('/').slice(0, -1).filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

const LANGUAGES = {
  js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'tsx',
  py: 'python', rb: 'ruby', php: 'php', go: 'go', rs: 'rust', java: 'java',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp',
  kt: 'kotlin', swift: 'swift', sql: 'sql', sh: 'bash', bash: 'bash', zsh: 'bash',
  json: 'json', json5: 'json', css: 'css', scss: 'scss', less: 'less',
  html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', svelte: 'markup',
  md: 'markdown', markdown: 'markdown', yml: 'yaml', yaml: 'yaml',
  toml: 'ini', ini: 'ini', conf: 'ini', env: 'ini', txt: 'text', log: 'text',
};

/** Syntax-highlighter language for a path, guessed from its extension. */
export function languageForPath(filePath = '') {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  return LANGUAGES[ext] || 'text';
}

/** Last folder of a path, for the explorer header. */
export function baseFolderName(dirPath = '') {
  const parts = String(dirPath).split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || dirPath || '';
}

/** Byte size for the viewer header. */
export function formatSize(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
