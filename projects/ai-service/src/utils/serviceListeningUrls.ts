import os, { type NetworkInterfaceInfo } from 'node:os';

type NetworkInterfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

export function formatServiceListeningMessage(
  port: number,
  host?: string,
  networkInterfaces: NetworkInterfaces = os.networkInterfaces(),
): string {
  return `service ready at ${resolveServiceListeningUrls(port, host, networkInterfaces).join(' | ')}`;
}

export function resolveServiceListeningUrls(
  port: number,
  host?: string,
  networkInterfaces: NetworkInterfaces = os.networkInterfaces(),
): string[] {
  const normalizedHost = String(host || '').trim().toLowerCase();
  if (normalizedHost && !isWildcardHost(normalizedHost)) {
    return [createUrl(isLoopbackHost(normalizedHost) ? 'localhost' : normalizedHost, port)];
  }

  const addresses = Object.values(networkInterfaces)
    .flatMap((entries) => entries || [])
    .filter((entry) => entry.family === 'IPv4' && !entry.internal && isPrivateIpv4(entry.address))
    .map((entry) => entry.address);

  return [
    createUrl('localhost', port),
    ...[...new Set(addresses)].sort().map((address) => createUrl(address, port)),
  ];
}

function createUrl(host: string, port: number): string {
  return `http://${host}:${port}`;
}

function isWildcardHost(host: string): boolean {
  return host === '0.0.0.0' || host === '::' || host === '[::]';
}

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function isPrivateIpv4(address: string): boolean {
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168);
}
