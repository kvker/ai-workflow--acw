const path = require('node:path') as typeof import('node:path');

function resolveServiceRoot(moduleDirectory: string): string {
  const sourceLayoutRoot = path.resolve(moduleDirectory, '../..');
  return path.basename(sourceLayoutRoot) === 'dist'
    ? path.dirname(sourceLayoutRoot)
    : sourceLayoutRoot;
}

export { resolveServiceRoot };
