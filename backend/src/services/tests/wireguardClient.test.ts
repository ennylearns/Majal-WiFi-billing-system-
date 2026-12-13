import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  SystemWireguard,
  FakeWireguard,
  createWireguardClient,
} from '../wireguardClient';
import { generateWireguardKeyPair } from '../wireguardUtils';

describe('FakeWireguard', () => {
  test('exposes configured tunnel metadata and server IP', () => {
    const client = new FakeWireguard({
      interfaceName: 'wg-fake',
      serverEndpoint: 'vpn.test.org:51820',
      serverPublicKey: 'server-pub-key=',
      subnet: '10.200.0.0/24',
    });

    assert.equal(client.getInterfaceName(), 'wg-fake');
    assert.equal(client.getServerEndpoint(), 'vpn.test.org:51820');
    assert.equal(client.getServerPublicKey(), 'server-pub-key=');
    assert.equal(client.getSubnet(), '10.200.0.0/24');
    assert.equal(client.getServerIp(), '10.200.0.1');
  });

  test('tracks added and removed peers with controllable handshake state', async () => {
    const client = new FakeWireguard();
    const kp = generateWireguardKeyPair();

    await client.addPeer(kp.publicKey, '10.250.0.2/32');
    const peer = client.getPeer(kp.publicKey);
    assert.ok(peer);
    assert.equal(peer.tunnelIp, '10.250.0.2');
    assert.equal(peer.allowedIps, '10.250.0.2/32');

    const initialStatus = await client.getPeerHandshake(kp.publicKey);
    assert.equal(initialStatus.isConnected, true);
    assert.ok(initialStatus.lastHandshakeTime instanceof Date);

    const staleTime = new Date(Date.now() - 5 * 60 * 1000);
    client.setHandshake(kp.publicKey, staleTime);
    const staleStatus = await client.getPeerHandshake(kp.publicKey);
    assert.equal(staleStatus.isConnected, false);
    assert.equal(staleStatus.lastHandshakeTime?.getTime(), staleTime.getTime());

    client.setHandshake(kp.publicKey, null);
    const pendingStatus = await client.getPeerHandshake(kp.publicKey);
    assert.equal(pendingStatus.isConnected, false);
    assert.equal(pendingStatus.lastHandshakeTime, null);

    await client.removePeer(kp.publicKey);
    assert.equal(client.getPeer(kp.publicKey), undefined);
    const removedStatus = await client.getPeerHandshake(kp.publicKey);
    assert.equal(removedStatus.isConnected, false);
    assert.equal(removedStatus.lastHandshakeTime, null);
  });

  test('returns all peer handshakes map', async () => {
    const client = new FakeWireguard();
    const recentTime = new Date(Date.now() - 30 * 1000);
    const staleTime = new Date(Date.now() - 10 * 60 * 1000);

    client.setHandshake('pk-online', recentTime);
    client.setHandshake('pk-offline', staleTime);
    await client.addPeer('pk-pending', '10.250.0.4');
    client.setHandshake('pk-pending', null);

    const handshakes = await client.getAllPeerHandshakes();
    assert.equal(handshakes.get('pk-online')?.isConnected, true);
    assert.equal(handshakes.get('pk-offline')?.isConnected, false);
    assert.equal(handshakes.get('pk-offline')?.lastHandshakeTime?.getTime(), staleTime.getTime());
    assert.equal(handshakes.get('pk-pending')?.isConnected, false);
    assert.equal(handshakes.get('pk-pending')?.lastHandshakeTime, null);
  });

  test('supports configurable health check and failure injection', async () => {
    const client = new FakeWireguard();
    assert.deepEqual(await client.checkHealth(), {
      status: 'ok',
      message: 'Interface active',
    });

    client.setHealth({ status: 'error', message: 'Interface down' });
    assert.deepEqual(await client.checkHealth(), {
      status: 'error',
      message: 'Interface down',
    });

    client.setFailAddPeer('wg set failed');
    await assert.rejects(() => client.addPeer('pk-1', '10.250.0.2'), {
      message: 'wg set failed',
    });
    assert.equal(client.getPeer('pk-1'), undefined);
  });
});

describe('SystemWireguard - Transport Edge', () => {
  test('executes wg set add and remove peer with normalized /32 allowed-ips', async () => {
    const executedCommands: string[] = [];
    const client = new SystemWireguard({
      interfaceName: 'wg0',
      execFn: async (cmd) => {
        executedCommands.push(cmd);
        return { stdout: '', stderr: '' };
      },
    });

    const kp = generateWireguardKeyPair();
    await client.addPeer(kp.publicKey, '10.250.0.5/32');
    await client.removePeer(kp.publicKey);

    assert.deepEqual(executedCommands, [
      `wg set wg0 peer "${kp.publicKey}" allowed-ips "10.250.0.5/32"`,
      `wg set wg0 peer "${kp.publicKey}" remove`,
    ]);
  });

  test('parses latest-handshakes output for connected, stale, epoch-0, and unknown peers without mock fallback', async () => {
    const kpConnected = generateWireguardKeyPair();
    const kpStale = generateWireguardKeyPair();
    const kpNever = generateWireguardKeyPair();
    const recentEpoch = Math.floor((Date.now() - 60 * 1000) / 1000);
    const staleEpoch = Math.floor((Date.now() - 4 * 60 * 1000) / 1000);

    const client = new SystemWireguard({
      interfaceName: 'wg0',
      execFn: async (cmd) => {
        if (cmd === 'wg show wg0 latest-handshakes') {
          return {
            stdout: [
              `${kpConnected.publicKey}\t${recentEpoch}`,
              `${kpStale.publicKey}\t${staleEpoch}`,
              `${kpNever.publicKey}\t0`,
            ].join('\n'),
            stderr: '',
          };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const kpAddedButNotInWg = generateWireguardKeyPair();
    await client.addPeer(kpAddedButNotInWg.publicKey, '10.250.0.9');

    const connected = await client.getPeerHandshake(kpConnected.publicKey);
    assert.equal(connected.isConnected, true);
    assert.equal(connected.lastHandshakeTime?.getTime(), recentEpoch * 1000);

    const stale = await client.getPeerHandshake(kpStale.publicKey);
    assert.equal(stale.isConnected, false);
    assert.equal(stale.lastHandshakeTime?.getTime(), staleEpoch * 1000);

    const never = await client.getPeerHandshake(kpNever.publicKey);
    assert.equal(never.isConnected, false);
    assert.equal(never.lastHandshakeTime, null);

    const notInWg = await client.getPeerHandshake(kpAddedButNotInWg.publicKey);
    assert.equal(notInWg.isConnected, false);
    assert.equal(notInWg.lastHandshakeTime, null);

    const all = await client.getAllPeerHandshakes();
    assert.equal(all.size, 3);
    assert.equal(all.get(kpConnected.publicKey)?.isConnected, true);
    assert.equal(all.get(kpStale.publicKey)?.isConnected, false);
    assert.equal(all.get(kpNever.publicKey)?.lastHandshakeTime, null);
    assert.equal(all.has(kpAddedButNotInWg.publicKey), false);
  });

  test('checkHealth runs wg show and maps success and failure to WireguardHealthResult', async () => {
    const healthyClient = new SystemWireguard({
      execFn: async (cmd) => {
        assert.equal(cmd, 'wg show');
        return { stdout: 'interface: wg0', stderr: '' };
      },
    });
    assert.deepEqual(await healthyClient.checkHealth(), {
      status: 'ok',
      message: 'Interface active',
    });

    const failingClient = new SystemWireguard({
      execFn: async () => {
        throw new Error('Command failed: wg show');
      },
    });
    const health = await failingClient.checkHealth();
    assert.equal(health.status, 'error');
    assert.ok(health.message.includes('Command failed: wg show'));
  });

  test('throws descriptive error when wg binary is missing', async () => {
    const client = new SystemWireguard({
      interfaceName: 'wg0',
      execFn: async () => {
        const err = new Error('spawn wg ENOENT');
        (err as any).code = 'ENOENT';
        throw err;
      },
    });

    const kp = generateWireguardKeyPair();
    await assert.rejects(
      () => client.addPeer(kp.publicKey, '10.250.0.2'),
      (err: Error) => {
        assert.ok(err instanceof Error);
        assert.ok(err.message.includes('wg'));
        assert.ok(err.message.includes('MOCK_WIREGUARD'));
        return true;
      }
    );
  });
});

describe('createWireguardClient - Startup Selection', () => {
  test('selects FakeWireguard when MOCK_WIREGUARD is true', () => {
    const client = createWireguardClient({
      MOCK_WIREGUARD: 'true',
      WIREGUARD_INTERFACE: 'wg-dev',
      WIREGUARD_SUBNET: '10.220.0.0/24',
    });

    assert.ok(client instanceof FakeWireguard);
    assert.equal(client.getInterfaceName(), 'wg-dev');
    assert.equal(client.getServerIp(), '10.220.0.1');
  });

  test('selects SystemWireguard when MOCK_WIREGUARD is not true', () => {
    const client = createWireguardClient({
      WIREGUARD_INTERFACE: 'wg-prod',
      WIREGUARD_SERVER_ENDPOINT: 'vpn.example.com:51820',
      WIREGUARD_SERVER_PUBLIC_KEY: 'pub-key=',
      WIREGUARD_SUBNET: '10.250.0.0/24',
    });

    assert.ok(client instanceof SystemWireguard);
    assert.equal(client.getInterfaceName(), 'wg-prod');
    assert.equal(client.getServerEndpoint(), 'vpn.example.com:51820');
    assert.equal(client.getServerPublicKey(), 'pub-key=');
    assert.equal(client.getServerIp(), '10.250.0.1');
  });
});
