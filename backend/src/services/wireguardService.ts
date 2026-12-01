import { WireguardClient, createWireguardClient } from './wireguardClient';

export const wireguardService: WireguardClient = createWireguardClient();
export default wireguardService;
