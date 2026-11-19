import assert from 'node:assert/strict';
import http, { type OutgoingHttpHeaders, type Server } from 'node:http';

export interface JsonRequestOptions {
  method: string;
  path: string;
  headers?: OutgoingHttpHeaders;
  body?: unknown;
}

export interface JsonHttpResponse {
  statusCode: number;
  body: unknown;
}

export function requestJson(server: Server, options: JsonRequestOptions): Promise<JsonHttpResponse> {
  const { method, path: requestPath, headers = {}, body } = options;
  const payload = body === undefined ? null : JSON.stringify(body);
  const address = server.address();
  assert.ok(address && typeof address !== 'string', '测试服务必须监听 TCP 端口');

  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: '127.0.0.1',
      port: address.port,
      method,
      path: requestPath,
      headers: {
        ...headers,
        ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
      },
    }, (response) => {
      let responseBody = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => { responseBody += chunk; });
      response.on('end', () => {
        const parsedBody: unknown = responseBody ? JSON.parse(responseBody) : null;
        resolve({ statusCode: response.statusCode ?? 0, body: parsedBody });
      });
    });
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => {
    if (!error || error.code === 'ERR_SERVER_NOT_RUNNING') resolve();
    else reject(error);
  }));
}

export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${label} 必须是对象`);
  return value as Record<string, unknown>;
}
