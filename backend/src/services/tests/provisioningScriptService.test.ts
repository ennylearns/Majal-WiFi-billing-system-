import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { generateProvisioningScript } from '../provisioningScriptService';

describe('ProvisioningScriptService - generateProvisioningScript', () => {
  const baseRouter = {
    id: 'router-uuid-1234',
    name: 'Downtown Hotspot',
    username: 'api_user_downtown',
    password: 'secure_password_999',
    wgPrivateKey: 'cGFzc3dvcmQxMjM0NTY3ODkwMTIzNDU2Nzg5MDEyMzQ=',
    wgTunnelIp: '10.250.0.5'
  };

  test('generates idempotent RouterOS v7 script with correct system identity', () => {
    const script = generateProvisioningScript(baseRouter);
    assert.ok(script.includes('/system/identity set name="Downtown Hotspot"'));
  });

  test('escapes RouterOS special characters in router name and password', () => {
    const script = generateProvisioningScript({
      ...baseRouter,
      name: 'Cafe "North" $1',
      password: 'p@ss$"\\123'
    });
    assert.ok(script.includes('/system/identity set name="Cafe \\"North\\" \\$1"'));
    assert.ok(script.includes('password="p@ss\\$\\"\\\\123"'));
  });

  test('configures WireGuard interface wg-majal with private key and tunnel IP', () => {
    const script = generateProvisioningScript(baseRouter);
    assert.ok(script.includes(':if ([:len [/interface/wireguard find name="wg-majal"]] = 0)'));
    assert.ok(script.includes('/interface/wireguard add name="wg-majal"'));
    assert.ok(script.includes(baseRouter.wgPrivateKey));
    assert.ok(script.includes(':if ([:len [/ip/address find interface="wg-majal"]] = 0)'));
    assert.ok(script.includes('address="10.250.0.5/24"'));
  });

  test('configures WireGuard server peer with keepalive and server endpoint', () => {
    const script = generateProvisioningScript(baseRouter, {
      serverEndpoint: 'vpn.majal.example.com:51820',
      serverPublicKey: 'serverPubKeyBase64=',
      serverIp: '10.250.0.1'
    });
    assert.ok(script.includes(':if ([:len [/interface/wireguard/peers find interface="wg-majal"]] = 0)'));
    assert.ok(script.includes('public-key="serverPubKeyBase64="'));
    assert.ok(script.includes('endpoint-address="vpn.majal.example.com"'));
    assert.ok(script.includes('endpoint-port=51820'));
    assert.ok(script.includes('persistent-keepalive=25s'));
  });

  test('configures API service lockdown and WireGuard firewall input accept rule', () => {
    const script = generateProvisioningScript(baseRouter, {
      serverIp: '10.250.0.1'
    });
    assert.ok(script.includes('/ip/service set api port=8728 address="10.250.0.1/32" disabled=no'));
    assert.ok(
      script.includes(
        '/ip/firewall/filter add chain=input in-interface="wg-majal" src-address="10.250.0.1" protocol=tcp dst-port=8728 action=accept comment="majal-wg-api" place-before=0'
      )
    );
  });

  test('configures dedicated billing-api user group and API user', () => {
    const script = generateProvisioningScript(baseRouter);
    assert.ok(script.includes(':if ([:len [/user/group find name="billing-api"]] = 0)'));
    assert.ok(script.includes('/user/group add name="billing-api" policy="api,read,write,policy,test"'));
    assert.ok(script.includes(':if ([:len [/user find name="api_user_downtown"]] = 0)'));
    assert.ok(script.includes('/user add name="api_user_downtown" group="billing-api" password="secure_password_999"'));
  });

  test('configures Walled Garden entries for portal domain, API domain, and Bachs', () => {
    const script = generateProvisioningScript(baseRouter, {
      portalDomain: 'isp.majalhq.com',
      apiDomain: 'mvisp.tech'
    });
    assert.ok(script.includes('/ip/hotspot/walled-garden add dst-host="isp.majalhq.com" action=allow'));
    assert.ok(script.includes('/ip/hotspot/walled-garden add dst-host="mvisp.tech" action=allow'));
    assert.ok(script.includes('/ip/hotspot/walled-garden add dst-host="*bachs.io*" action=allow'));
    assert.ok(!script.includes('paystack'));
  });

  test('escapes quotes and hotspot tokens in login.html and handles flash/hotspot', () => {
    const script = generateProvisioningScript(baseRouter, {
      portalDomain: 'isp.majalhq.com'
    });
    assert.ok(script.includes(':if ([:len [/file find name="flash/hotspot"]] > 0)'));
    assert.ok(script.includes('/ip/hotspot/profile set [find default=yes] html-directory=$hsDir'));
    assert.ok(script.includes('/file set [find name=$loginFile] contents="'));
    const escapedUrl =
      'https://isp.majalhq.com/?routerId=router-uuid-1234&router=\\$(identity)&mac=\\$(mac)&ip=\\$(ip)';
    assert.ok(
      script.includes(`<meta http-equiv=\\"refresh\\" content=\\"0; url=${escapedUrl}\\">`),
      'meta refresh redirect should escape quotes and hotspot tokens for RouterOS'
    );
    assert.ok(
      script.includes(`window.location.href='${escapedUrl}';`),
      'javascript redirect should escape hotspot tokens for RouterOS'
    );
  });

  test('wraps section 7 local variables in a scope block for Winbox terminal paste', () => {
    const script = generateProvisioningScript(baseRouter, {
      portalDomain: 'isp.majalhq.com'
    });
    const section7 = script.split('# 7. Hotspot Profile & Captive Portal Redirect')[1]?.trim() || '';
    assert.ok(section7.startsWith('{'), 'section 7 must open a { } block to keep :local vars in scope');
    assert.ok(section7.endsWith('}'), 'section 7 must close its { } block');
    assert.ok(section7.includes(':local hsDir "hotspot"'));
    assert.ok(section7.includes(':local loginFile ($hsDir . "/login.html")'));
    assert.ok(section7.includes('/file add name=$loginFile contents="'));
  });

  test('ensures all resource creation blocks are idempotent', () => {
    const script = generateProvisioningScript(baseRouter);
    assert.ok(!script.includes('add name="wg-majal"\n'));
    assert.ok(script.includes(':if ([:len [/ip/firewall/filter find comment="majal-wg-api"]] = 0)'));
    assert.ok(script.includes(':if ([:len [/file find name=$loginFile]] > 0)'));
  });
});
