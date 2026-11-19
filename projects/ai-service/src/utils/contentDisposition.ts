const path = require('node:path');

function createContentDisposition(type: 'attachment' | 'inline', fileName: unknown): string {
  const dispositionType = type === 'attachment' ? 'attachment' : 'inline';
  const displayName = String(fileName || 'download');
  const fallbackName = createAsciiFileNameFallback(displayName);
  const encodedName = encodeURIComponent(displayName).replace(/['()*]/g, (value) => (
    `%${value.charCodeAt(0).toString(16).toUpperCase()}`
  ));

  return `${dispositionType}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`;
}

function createInlineContentDisposition(fileName: unknown): string {
  return createContentDisposition('inline', fileName);
}

function createAsciiFileNameFallback(fileName: string): string {
  const extension = sanitizeHeaderFileName(path.extname(fileName));
  const baseName = sanitizeHeaderFileName(path.basename(fileName, path.extname(fileName)));
  const asciiBaseName = baseName
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .trim();
  const fallbackBaseName = asciiBaseName || 'download';

  return `${fallbackBaseName}${extension}`;
}

function sanitizeHeaderFileName(fileName: unknown): string {
  return String(fileName || '').replace(/[\r\n"\\;]+/g, '_').replace(/[^\x20-\x7E]/g, '_');
}

export {
  createInlineContentDisposition,
};
