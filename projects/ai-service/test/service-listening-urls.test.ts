import assert from 'node:assert/strict';
import type { NetworkInterfaceInfo } from 'node:os';
import test from 'node:test';
import {
  formatServiceListeningMessage,
  resolveServiceListeningUrls,
} from '../src/utils/serviceListeningUrls';

function networkEntry(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: '255.255.255.0',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal,
    cidr: `${address}/24`,
  };
}

test('通配监听同时展示 localhost 和稳定去重的局域网 IPv4 地址', () => {
  const interfaces = {
    en0: [networkEntry('172.16.19.178'), networkEntry('192.168.1.20')],
    en1: [networkEntry('172.16.19.178')],
    lo0: [networkEntry('127.0.0.1', true)],
    vpn: [networkEntry('203.0.113.10')],
  };

  assert.deepEqual(resolveServiceListeningUrls(13102, '0.0.0.0', interfaces), [
    'http://localhost:13102',
    'http://172.16.19.178:13102',
    'http://192.168.1.20:13102',
  ]);
  assert.equal(
    formatServiceListeningMessage(13102, '0.0.0.0', interfaces),
    'service ready at http://localhost:13102 | http://172.16.19.178:13102 | http://192.168.1.20:13102',
  );
});

test('仅监听回环地址时不输出不可访问的局域网地址', () => {
  const interfaces = { en0: [networkEntry('172.16.19.178')] };

  assert.deepEqual(resolveServiceListeningUrls(13104, '127.0.0.1', interfaces), [
    'http://localhost:13104',
  ]);
});

test('显式监听单个网络地址时只输出该地址', () => {
  assert.deepEqual(resolveServiceListeningUrls(13104, '172.16.19.178', {}), [
    'http://172.16.19.178:13104',
  ]);
});
