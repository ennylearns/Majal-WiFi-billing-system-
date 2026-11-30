import {
  WireguardClient,
  SystemWireguard,
  FakeWireguard,
  createWireguardClient,
  PeerHandshakeStatus,
  WireguardPeerRecord,
  WireguardHealthResult,
  CommandExecFn,
  WireguardClientConfig,
  SystemWireguardConfig,
  WireguardClientEnv,
} from './wireguardClient';
import {
  WireguardKeyPair,
  WireguardSubnetDetails,
  generateWireguardKeyPair,
  deriveWireguardPublicKey,
  parseWireguardSubnet,
  getWireguardServerIp,
  allocateWireguardTunnelIp,
} from './wireguardUtils';

export {
  WireguardClient,
  SystemWireguard,
  FakeWireguard,
  createWireguardClient,
  PeerHandshakeStatus,
  WireguardPeerRecord,
  WireguardHealthResult,
  CommandExecFn,
  WireguardClientConfig,
  SystemWireguardConfig,
  WireguardClientEnv,
  WireguardKeyPair,
  WireguardSubnetDetails,
  generateWireguardKeyPair,
  deriveWireguardPublicKey,
  parseWireguardSubnet,
  getWireguardServerIp,
  allocateWireguardTunnelIp,
};

export const wireguardService: WireguardClient = createWireguardClient();
export default wireguardService;
