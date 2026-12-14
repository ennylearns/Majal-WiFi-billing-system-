import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  SystemWireguard,
  FakeWireguard,
  createWireguardClient,
} from '../wireguardClient';
import { generateWireguardKeyPair } from '../wireguardUtils';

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
