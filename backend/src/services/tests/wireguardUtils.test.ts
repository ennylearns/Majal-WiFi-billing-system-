import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateWireguardKeyPair,
  deriveWireguardPublicKey,
  getWireguardServerIp,
  allocateWireguardTunnelIp,
} from '../wireguardUtils';

describe('wireguardUtils - Keypair Generation and Derivation', () => {
  test('generates valid 32-byte base64 X25519 keypair', () => {
    const keyPair = generateWireguardKeyPair();
    assert.ok(keyPair.publicKey);
    assert.ok(keyPair.privateKey);

    const pubBuffer = Buffer.from(keyPair.publicKey, 'base64');
    const privBuffer = Buffer.from(keyPair.privateKey, 'base64');

    assert.equal(pubBuffer.length, 32);
    assert.equal(privBuffer.length, 32);
    assert.equal(keyPair.publicKey.length, 44);
    assert.equal(keyPair.privateKey.length, 44);
  });

  test('generates unique keypairs on successive calls', () => {
    const kp1 = generateWireguardKeyPair();
    const kp2 = generateWireguardKeyPair();
    assert.notEqual(kp1.publicKey, kp2.publicKey);
    assert.notEqual(kp1.privateKey, kp2.privateKey);
  });

  test('derives matching public key from private key', () => {
    const keyPair = generateWireguardKeyPair();
    const derivedPub = deriveWireguardPublicKey(keyPair.privateKey);
    assert.equal(derivedPub, keyPair.publicKey);
  });

  test('throws when deriving public key from invalid private key length', () => {
    assert.throws(
      () => deriveWireguardPublicKey(Buffer.from('short').toString('base64')),
      /Invalid WireGuard private key length/
    );
  });
});

describe('wireguardUtils - Subnet and IP Allocation', () => {
  test('reserves .1 as server IP for subnet', () => {
    assert.equal(getWireguardServerIp('10.250.0.0/24'), '10.250.0.1');
    assert.equal(getWireguardServerIp('10.200.0.0/24'), '10.200.0.1');
  });

  test('allocates first router IP starting at .2 when no IPs are used', () => {
    assert.equal(allocateWireguardTunnelIp('10.250.0.0/24'), '10.250.0.2');
  });

  test('allocates next sequential IP when existing IPs are provided', () => {
    assert.equal(
      allocateWireguardTunnelIp('10.250.0.0/24', ['10.250.0.2', '10.250.0.3']),
      '10.250.0.4'
    );
  });

  test('fills gaps from freed or deleted IPs', () => {
    assert.equal(
      allocateWireguardTunnelIp('10.250.0.0/24', ['10.250.0.2', '10.250.0.4']),
      '10.250.0.3'
    );
  });

  test('normalizes CIDR suffixes in used IPs', () => {
    assert.equal(
      allocateWireguardTunnelIp('10.250.0.0/24', ['10.250.0.2/32', ' 10.250.0.3/24 ']),
      '10.250.0.4'
    );
  });

  test('throws when subnet pool is completely exhausted', () => {
    assert.equal(allocateWireguardTunnelIp('10.250.0.0/30'), '10.250.0.2');
    assert.throws(
      () => allocateWireguardTunnelIp('10.250.0.0/30', ['10.250.0.2']),
      /No available IP addresses/
    );
  });
});
