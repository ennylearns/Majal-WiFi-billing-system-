import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  MikrotikHotspot,
  FakeHotspot,
  HotspotCredentials,
  RouterOSTransport,
  createDefaultHotspotClientFactory,
  formatSessionTimeout,
} from "../hotspotClient";

interface RecordedCommand {
  command: string;
  params?: string[];
}

class FakeRouterOSTransport implements RouterOSTransport {
  public connectCalls = 0;
  public closeCalls = 0;
  public commands: RecordedCommand[] = [];
  public responses = new Map<string, any[]>();
  public connectError: Error | null = null;
  public writeError: Error | null = null;
  public closeError: Error | null = null;

  async connect(): Promise<this> {
    this.connectCalls++;
    if (this.connectError) {
      throw this.connectError;
    }
    return this;
  }

  async close(): Promise<this> {
    this.closeCalls++;
    if (this.closeError) {
      throw this.closeError;
    }
    return this;
  }

  async write(command: string, params?: string[]): Promise<any[]> {
    this.commands.push({ command, params });
    if (this.writeError) {
      throw this.writeError;
    }
    return this.responses.get(command) ?? [];
  }
}

describe("MikrotikHotspot - Credentials & Transport Contract", () => {
  const credentials: HotspotCredentials = {
    host: "10.250.0.10",
    port: 8728,
    username: "router-admin",
    password: "secret",
  };

  test("validates credentials and parses port", () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(
      {
        host: " 10.250.0.10 ",
        port: "8729",
        username: " admin ",
        password: "pw",
      },
      transport
    );

    assert.equal(client.host, "10.250.0.10");
    assert.equal(client.port, 8729);
    assert.equal(client.username, "admin");
    assert.equal(client.password, "pw");

    assert.throws(
      () => new (MikrotikHotspot as any)(),
      /requires explicit credentials/
    );
    assert.throws(
      () => new MikrotikHotspot({ host: "  ", username: "admin" }),
      /requires explicit credentials/
    );
    assert.throws(
      () => new MikrotikHotspot({ host: "10.0.0.1", username: "  " }),
      /requires explicit credentials/
    );
  });

  test("provisionHotspotSession reuses a single RouterOS connection for profile, user, and active login", async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.provisionHotspotSession({
      profileName: "trial_10m",
      rateLimit: "2M/1M",
      sessionTimeout: "10m",
      username: "trial_fast",
      password: "trial_fast",
      ipAddress: "10.5.50.55",
      macAddress: "aa:bb:cc:dd:ee:01",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/user/profile/add",
        params: [
          "=name=trial_10m",
          "=rate-limit=2M/1M",
          "=session-timeout=10m",
          "=shared-users=1",
          "=status-autorefresh=1m",
        ],
      },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=trial_fast"],
      },
      {
        command: "/ip/hotspot/user/add",
        params: [
          "=name=trial_fast",
          "=password=trial_fast",
          "=profile=trial_10m",
          "=disabled=no",
        ],
      },
      {
        command: "/ip/hotspot/active/login",
        params: [
          "=user=trial_fast",
          "=password=trial_fast",
          "=ip=10.5.50.55",
          "=mac-address=aa:bb:cc:dd:ee:01",
        ],
      },
    ]);
  });

  test("provisionHotspotSession rethrows non-already-exists profile errors and closes connection in finally", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("WireGuard tunnel unreachable");
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await assert.rejects(
      () =>
        client.provisionHotspotSession({
          profileName: "plan_err",
          rateLimit: "5M/5M",
          sessionTimeout: "3600s",
          username: "AA:BB:CC:DD:EE:09",
          password: "",
          ipAddress: "10.5.50.59",
        }),
      /WireGuard tunnel unreachable/
    );
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);

    const alreadyExistsTransport = new FakeRouterOSTransport();
    alreadyExistsTransport.write = async (
      command: string,
      params?: string[]
    ) => {
      alreadyExistsTransport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("failure: already have profile with such name");
      }
      return [];
    };
    const alreadyClient = new MikrotikHotspot(
      credentials,
      alreadyExistsTransport
    );

    await assert.doesNotReject(() =>
      alreadyClient.provisionHotspotSession({
        profileName: "plan_existing",
        rateLimit: "5M/5M",
        sessionTimeout: "3600s",
        username: "AA:BB:CC:DD:EE:09",
        password: "",
        ipAddress: "10.5.50.59",
      })
    );
    assert.equal(alreadyExistsTransport.connectCalls, 1);
    assert.equal(alreadyExistsTransport.closeCalls, 1);
    assert.equal(
      alreadyExistsTransport.commands.some(
        (c) => c.command === "/ip/hotspot/active/login"
      ),
      true
    );
  });

  test("provisionHotspotSession disconnects stale active entries before login when disconnectBeforeLogin is true", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/ip/hotspot/active/print", [
      { ".id": "*ACT_STALE", user: "AA:BB:CC:DD:EE:08" },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.provisionHotspotSession({
      profileName: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:08",
      password: "",
      ipAddress: "10.5.50.88",
      macAddress: "aa:bb:cc:dd:ee:08",
      disconnectBeforeLogin: true,
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/user/profile/add",
        params: [
          "=name=plan_1h",
          "=rate-limit=10M/10M",
          "=session-timeout=3600s",
          "=shared-users=1",
          "=status-autorefresh=1m",
        ],
      },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=AA:BB:CC:DD:EE:08"],
      },
      {
        command: "/ip/hotspot/user/add",
        params: [
          "=name=AA:BB:CC:DD:EE:08",
          "=password=",
          "=profile=plan_1h",
          "=disabled=no",
        ],
      },
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=AA:BB:CC:DD:EE:08"],
      },
      {
        command: "/ip/hotspot/active/remove",
        params: ["=.id=*ACT_STALE"],
      },
      {
        command: "/ip/hotspot/active/login",
        params: [
          "=user=AA:BB:CC:DD:EE:08",
          "=password=",
          "=ip=10.5.50.88",
          "=mac-address=aa:bb:cc:dd:ee:08",
        ],
      },
    ]);
  });

  test("reconnectHotspotSession logs in on a single connection without disconnecting by default", async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:01",
      password: "",
      ipAddress: "10.5.50.60",
      macAddress: "aa:bb:cc:dd:ee:01",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/active/login",
        params: [
          "=user=AA:BB:CC:DD:EE:01",
          "=password=",
          "=ip=10.5.50.60",
          "=mac-address=aa:bb:cc:dd:ee:01",
        ],
      },
    ]);
  });

  test("reconnectHotspotSession disconnects stale active entries before login on IP change and ignores already-logged-in", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/ip/hotspot/active/print", [
      { ".id": "*ACT1", user: "AA:BB:CC:DD:EE:02" },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:02",
      password: "",
      ipAddress: "10.5.50.77",
      disconnectBeforeLogin: true,
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=AA:BB:CC:DD:EE:02"],
      },
      { command: "/ip/hotspot/active/remove", params: ["=.id=*ACT1"] },
      {
        command: "/ip/hotspot/active/login",
        params: ["=user=AA:BB:CC:DD:EE:02", "=password=", "=ip=10.5.50.77"],
      },
    ]);

    const alreadyLoggedInTransport = new FakeRouterOSTransport();
    const originalWrite = alreadyLoggedInTransport.write.bind(
      alreadyLoggedInTransport
    );
    alreadyLoggedInTransport.write = async (command, params) => {
      if (command === "/ip/hotspot/active/login") {
        throw new Error("user AA:BB:CC:DD:EE:02 already logged in");
      }
      return originalWrite(command, params);
    };
    const alreadyClient = new MikrotikHotspot(
      credentials,
      alreadyLoggedInTransport
    );

    await assert.doesNotReject(() =>
      alreadyClient.reconnectHotspotSession({
        username: "AA:BB:CC:DD:EE:02",
        password: "",
        ipAddress: "10.5.50.77",
        disconnectBeforeLogin: true,
      })
    );
    assert.equal(alreadyLoggedInTransport.connectCalls, 1);
    assert.equal(alreadyLoggedInTransport.closeCalls, 1);
  });

  test("reconnectHotspotSession propagates target login errors and still closes transport", async () => {
    const transport = new FakeRouterOSTransport();
    transport.writeError = new Error("invalid username or password");
    const client = new MikrotikHotspot(credentials, transport);

    await assert.rejects(
      () =>
        client.reconnectHotspotSession({
          username: "AA:BB:CC:DD:EE:03",
          password: "",
          ipAddress: "10.5.50.88",
        }),
      /invalid username or password/
    );
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
  });

  test("revokeHotspotSession disconnects active entries and removes hotspot user on a single connection", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/ip/hotspot/active/print", [
      { ".id": "*ACT1", user: "AA:BB:CC:DD:EE:04" },
    ]);
    transport.responses.set("/ip/hotspot/user/print", [
      { ".id": "*U4", name: "AA:BB:CC:DD:EE:04" },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.revokeHotspotSession("AA:BB:CC:DD:EE:04");

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=AA:BB:CC:DD:EE:04"],
      },
      { command: "/ip/hotspot/active/remove", params: ["=.id=*ACT1"] },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=AA:BB:CC:DD:EE:04"],
      },
      { command: "/ip/hotspot/user/remove", params: ["=.id=*U4"] },
    ]);
  });

  test("revokeHotspotSession is a silent no-op when user and active sessions are absent and propagates errors", async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.revokeHotspotSession("ghost_user");

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      { command: "/ip/hotspot/active/print", params: ["?user=ghost_user"] },
      { command: "/ip/hotspot/user/print", params: ["?name=ghost_user"] },
    ]);

    transport.writeError = new Error("network timeout");
    await assert.rejects(
      () => client.revokeHotspotSession("ghost_user"),
      /network timeout/
    );
    assert.equal(transport.connectCalls, 2);
    assert.equal(transport.closeCalls, 2);
  });

  test("upgradeHotspotSession with ipAddress and previousUsername runs single connection in order", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (
        command === "/ip/hotspot/user/print" &&
        params?.[0] === "?name=trial_tok_1"
      ) {
        return [{ ".id": "*U_OLD", name: "trial_tok_1" }];
      }
      if (
        command === "/ip/hotspot/active/print" &&
        params?.[0] === "?user=trial_tok_1"
      ) {
        return [{ ".id": "*A_OLD", user: "trial_tok_1" }];
      }
      if (
        command === "/ip/hotspot/active/print" &&
        params?.[0] === "?user=AA:BB:CC:DD:EE:01"
      ) {
        return [{ ".id": "*A_STALE", user: "AA:BB:CC:DD:EE:01" }];
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await client.upgradeHotspotSession({
      profileName: "plan_paid",
      rateLimit: "5M/5M",
      sessionTimeout: "10800s",
      username: "AA:BB:CC:DD:EE:01",
      password: "",
      previousUsername: "trial_tok_1",
      ipAddress: "10.5.50.55",
      macAddress: "aa:bb:cc:dd:ee:01",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/user/profile/add",
        params: [
          "=name=plan_paid",
          "=rate-limit=5M/5M",
          "=session-timeout=10800s",
          "=shared-users=1",
          "=status-autorefresh=1m",
        ],
      },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=AA:BB:CC:DD:EE:01"],
      },
      {
        command: "/ip/hotspot/user/add",
        params: [
          "=name=AA:BB:CC:DD:EE:01",
          "=password=",
          "=profile=plan_paid",
          "=disabled=no",
        ],
      },
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=trial_tok_1"],
      },
      {
        command: "/ip/hotspot/active/remove",
        params: ["=.id=*A_OLD"],
      },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=trial_tok_1"],
      },
      {
        command: "/ip/hotspot/user/remove",
        params: ["=.id=*U_OLD"],
      },
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=AA:BB:CC:DD:EE:01"],
      },
      {
        command: "/ip/hotspot/active/remove",
        params: ["=.id=*A_STALE"],
      },
      {
        command: "/ip/hotspot/active/login",
        params: [
          "=user=AA:BB:CC:DD:EE:01",
          "=password=",
          "=ip=10.5.50.55",
          "=mac-address=aa:bb:cc:dd:ee:01",
        ],
      },
    ]);
  });

  test("transferHotspotSession upserts profile and replacement user before evicting previous user and logging in", async () => {
    const transport = new FakeRouterOSTransport();
    const origWrite = transport.write.bind(transport);
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (
        command === "/ip/hotspot/active/print" &&
        params?.[0] === "?user=AA:BB:CC:DD:EE:10"
      ) {
        return [{ ".id": "*ACT_OLD", user: "AA:BB:CC:DD:EE:10" }];
      }
      if (
        command === "/ip/hotspot/user/print" &&
        params?.[0] === "?name=AA:BB:CC:DD:EE:10"
      ) {
        return [{ ".id": "*USR_OLD", name: "AA:BB:CC:DD:EE:10" }];
      }
      if (
        command === "/ip/hotspot/active/print" &&
        params?.[0] === "?user=AA:BB:CC:DD:EE:20"
      ) {
        return [{ ".id": "*ACT_STALE", user: "AA:BB:CC:DD:EE:20" }];
      }
      if (
        command === "/ip/hotspot/user/print" &&
        params?.[0] === "?name=AA:BB:CC:DD:EE:20"
      ) {
        return [];
      }
      return origWrite(command, params);
    };
    const client = new MikrotikHotspot(credentials, transport);

    await client.transferHotspotSession({
      previousUsername: "AA:BB:CC:DD:EE:10",
      username: "AA:BB:CC:DD:EE:20",
      password: "",
      profile: {
        profileName: "plan_1h",
        rateLimit: "10M/10M",
        sessionTimeout: "3600s",
      },
      ipAddress: "10.5.50.20",
      macAddress: "aa:bb:cc:dd:ee:20",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(
      transport.commands.filter((c, i, arr) => {
        if (i === 0) return true;
        return (
          arr[i - 1].command !== c.command ||
          JSON.stringify(arr[i - 1].params) !== JSON.stringify(c.params)
        );
      }),
      [
        {
          command: "/ip/hotspot/user/profile/add",
          params: [
            "=name=plan_1h",
            "=rate-limit=10M/10M",
            "=session-timeout=3600s",
            "=shared-users=1",
            "=status-autorefresh=1m",
          ],
        },
        {
          command: "/ip/hotspot/user/print",
          params: ["?name=AA:BB:CC:DD:EE:20"],
        },
        {
          command: "/ip/hotspot/user/add",
          params: [
            "=name=AA:BB:CC:DD:EE:20",
            "=password=",
            "=profile=plan_1h",
            "=disabled=no",
          ],
        },
        {
          command: "/ip/hotspot/active/print",
          params: ["?user=AA:BB:CC:DD:EE:10"],
        },
        { command: "/ip/hotspot/active/remove", params: ["=.id=*ACT_OLD"] },
        {
          command: "/ip/hotspot/user/print",
          params: ["?name=AA:BB:CC:DD:EE:10"],
        },
        { command: "/ip/hotspot/user/remove", params: ["=.id=*USR_OLD"] },
        {
          command: "/ip/hotspot/active/print",
          params: ["?user=AA:BB:CC:DD:EE:20"],
        },
        { command: "/ip/hotspot/active/remove", params: ["=.id=*ACT_STALE"] },
        {
          command: "/ip/hotspot/active/login",
          params: [
            "=user=AA:BB:CC:DD:EE:20",
            "=password=",
            "=ip=10.5.50.20",
            "=mac-address=aa:bb:cc:dd:ee:20",
          ],
        },
      ]
    );
  });

  test("transferHotspotSession skips profile upsert when profile is omitted and uses default profile", async () => {
    const transport = new FakeRouterOSTransport();
    const client = new MikrotikHotspot(credentials, transport);

    await client.transferHotspotSession({
      previousUsername: "tok_legacy",
      username: "AA:BB:CC:DD:EE:30",
      password: "",
      ipAddress: "10.5.50.30",
      macAddress: "aa:bb:cc:dd:ee:30",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.equal(
      transport.commands.some(
        (c) => c.command === "/ip/hotspot/user/profile/add"
      ),
      false
    );
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=AA:BB:CC:DD:EE:30"],
      },
      {
        command: "/ip/hotspot/user/add",
        params: [
          "=name=AA:BB:CC:DD:EE:30",
          "=password=",
          "=profile=default",
          "=disabled=no",
        ],
      },
      { command: "/ip/hotspot/active/print", params: ["?user=tok_legacy"] },
      { command: "/ip/hotspot/user/print", params: ["?name=tok_legacy"] },
      {
        command: "/ip/hotspot/active/print",
        params: ["?user=AA:BB:CC:DD:EE:30"],
      },
      {
        command: "/ip/hotspot/active/login",
        params: [
          "=user=AA:BB:CC:DD:EE:30",
          "=password=",
          "=ip=10.5.50.30",
          "=mac-address=aa:bb:cc:dd:ee:30",
        ],
      },
    ]);
  });

  test("transferHotspotSession does not evict previousUsername when profile creation fails", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("failure: invalid rate-limit");
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await assert.rejects(
      () =>
        client.transferHotspotSession({
          previousUsername: "AA:BB:CC:DD:EE:10",
          username: "AA:BB:CC:DD:EE:20",
          password: "",
          profile: {
            profileName: "plan_bad",
            rateLimit: "bad",
            sessionTimeout: "3600s",
          },
          ipAddress: "10.5.50.20",
        }),
      /invalid rate-limit/
    );

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.equal(
      transport.commands.some(
        (c) =>
          c.command === "/ip/hotspot/active/print" &&
          c.params?.[0] === "?user=AA:BB:CC:DD:EE:10"
      ),
      false
    );
    assert.equal(
      transport.commands.some(
        (c) =>
          c.command === "/ip/hotspot/user/print" &&
          c.params?.[0] === "?name=AA:BB:CC:DD:EE:10"
      ),
      false
    );
  });

  test("isAlreadyExistsError propagates unrelated failure messages containing already and ignores plain object already exists", async () => {
    const unrelatedMessages = [
      "failure: cannot modify profile: already in use",
      "failure: max limit already reached",
    ];
    for (const message of unrelatedMessages) {
      const transport = new FakeRouterOSTransport();
      transport.write = async (command: string, params?: string[]) => {
        transport.commands.push({ command, params });
        if (command === "/ip/hotspot/user/profile/add") {
          throw new Error(message);
        }
        return [];
      };
      const client = new MikrotikHotspot(credentials, transport);
      await assert.rejects(
        () =>
          client.provisionHotspotSession({
            profileName: "plan_test",
            rateLimit: "5M/5M",
            sessionTimeout: "3600s",
            username: "AA:BB:CC:DD:EE:99",
            password: "",
            ipAddress: "10.5.50.99",
          }),
        new RegExp(message)
      );
      assert.equal(transport.closeCalls, 1);
    }

    const plainObjectTransport = new FakeRouterOSTransport();
    plainObjectTransport.write = async (command: string, params?: string[]) => {
      plainObjectTransport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw { message: "failure: item already exists" };
      }
      return [];
    };
    const plainObjectClient = new MikrotikHotspot(
      credentials,
      plainObjectTransport
    );
    await assert.doesNotReject(() =>
      plainObjectClient.provisionHotspotSession({
        profileName: "plan_existing",
        rateLimit: "5M/5M",
        sessionTimeout: "3600s",
        username: "AA:BB:CC:DD:EE:99",
        password: "",
        ipAddress: "10.5.50.99",
      })
    );
    assert.equal(plainObjectTransport.connectCalls, 1);
    assert.equal(plainObjectTransport.closeCalls, 1);
    assert.equal(
      plainObjectTransport.commands.some(
        (c) => c.command === "/ip/hotspot/active/login"
      ),
      true
    );
  });

  test("upgradeHotspotSession without ipAddress updates active simple queue in place on a single connection", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/ip/hotspot/user/print", [
      { ".id": "*U1", name: "AA:BB:CC:DD:EE:02" },
    ]);
    transport.responses.set("/queue/simple/print", [
      { ".id": "*Q1", name: "<hotspot-AA:BB:CC:DD:EE:02>" },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    await client.upgradeHotspotSession({
      profileName: "plan_paid",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:02",
      password: "",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.deepEqual(transport.commands, [
      {
        command: "/ip/hotspot/user/profile/add",
        params: [
          "=name=plan_paid",
          "=rate-limit=10M/10M",
          "=session-timeout=3600s",
          "=shared-users=1",
          "=status-autorefresh=1m",
        ],
      },
      {
        command: "/ip/hotspot/user/print",
        params: ["?name=AA:BB:CC:DD:EE:02"],
      },
      {
        command: "/ip/hotspot/user/set",
        params: [
          "=.id=*U1",
          "=password=",
          "=profile=plan_paid",
          "=disabled=no",
        ],
      },
      {
        command: "/queue/simple/print",
        params: ["?name=<hotspot-AA:BB:CC:DD:EE:02>"],
      },
      {
        command: "/queue/simple/set",
        params: ["=.id=*Q1", "=max-limit=10M/10M"],
      },
    ]);
  });

  test("upgradeHotspotSession treats already-exists profile, missing previousUsername, absent queue, and already-logged-in as silent no-ops", async () => {
    const errorsByCommand = new Map<string, Error>([
      [
        "/ip/hotspot/user/profile/add",
        new Error("failure: already have profile with such name"),
      ],
      [
        "/ip/hotspot/active/login",
        new Error("user AA:BB:CC:DD:EE:03 already logged in"),
      ],
    ]);
    const transport = new FakeRouterOSTransport();
    const originalWrite = transport.write.bind(transport);
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      const err = errorsByCommand.get(command);
      if (err) {
        throw err;
      }
      return transport.responses.get(command) ?? [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await assert.doesNotReject(() =>
      client.upgradeHotspotSession({
        profileName: "plan_existing",
        rateLimit: "5M/5M",
        sessionTimeout: "3600s",
        username: "AA:BB:CC:DD:EE:03",
        password: "",
        previousUsername: "missing_tok",
        ipAddress: "10.5.50.60",
        macAddress: "aa:bb:cc:dd:ee:03",
      })
    );
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.equal(
      transport.commands.filter((c) => c.command === "/ip/hotspot/user/remove")
        .length,
      0
    );
    assert.equal(
      transport.commands.filter(
        (c) => c.command === "/ip/hotspot/active/remove"
      ).length,
      0
    );

    transport.commands = [];
    transport.write = originalWrite;
    await assert.doesNotReject(() =>
      client.upgradeHotspotSession({
        profileName: "plan_existing",
        rateLimit: "5M/5M",
        sessionTimeout: "3600s",
        username: "AA:BB:CC:DD:EE:03",
        password: "",
      })
    );
    assert.equal(
      transport.commands.filter((c) => c.command === "/queue/simple/set")
        .length,
      0
    );
    assert.equal(transport.connectCalls, 2);
    assert.equal(transport.closeCalls, 2);
  });

  test("upgradeHotspotSession propagates non-idempotent profile and login errors and disconnects in finally", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("WireGuard tunnel unreachable");
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await assert.rejects(
      () =>
        client.upgradeHotspotSession({
          profileName: "plan_err",
          rateLimit: "5M/5M",
          sessionTimeout: "3600s",
          username: "AA:BB:CC:DD:EE:04",
          password: "",
          ipAddress: "10.5.50.61",
        }),
      /WireGuard tunnel unreachable/
    );
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);

    const transport2 = new FakeRouterOSTransport();
    transport2.write = async (command: string, params?: string[]) => {
      transport2.commands.push({ command, params });
      if (command === "/ip/hotspot/active/login") {
        throw new Error("invalid username or password");
      }
      return [];
    };
    const client2 = new MikrotikHotspot(credentials, transport2);

    await assert.rejects(
      () =>
        client2.upgradeHotspotSession({
          profileName: "plan_err",
          rateLimit: "5M/5M",
          sessionTimeout: "3600s",
          username: "AA:BB:CC:DD:EE:04",
          password: "",
          ipAddress: "10.5.50.61",
        }),
      /invalid username or password/
    );
    assert.equal(transport2.connectCalls, 1);
    assert.equal(transport2.closeCalls, 1);
  });

  test("transferHotspotSession treats existing profile and already logged in errors as no-ops", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("failure: already have user profile with this name");
      }
      if (command === "/ip/hotspot/active/login") {
        throw new Error("user AA:BB:CC:DD:EE:40 already logged in");
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await client.transferHotspotSession({
      previousUsername: "AA:BB:CC:DD:EE:10",
      username: "AA:BB:CC:DD:EE:40",
      password: "",
      profile: {
        profileName: "plan_1h",
        rateLimit: "10M/10M",
        sessionTimeout: "3600s",
      },
      ipAddress: "10.5.50.40",
      macAddress: "aa:bb:cc:dd:ee:40",
    });

    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
    assert.equal(
      transport.commands.some((c) => c.command === "/ip/hotspot/user/add"),
      true
    );
    assert.equal(
      transport.commands.some((c) => c.command === "/ip/hotspot/active/login"),
      true
    );
  });

  test("transferHotspotSession propagates unexpected RouterOS errors and closes connection in finally", async () => {
    const transport = new FakeRouterOSTransport();
    transport.write = async (command: string, params?: string[]) => {
      transport.commands.push({ command, params });
      if (command === "/ip/hotspot/user/profile/add") {
        throw new Error("invalid rate-limit syntax");
      }
      return [];
    };
    const client = new MikrotikHotspot(credentials, transport);

    await assert.rejects(
      () =>
        client.transferHotspotSession({
          previousUsername: "AA:BB:CC:DD:EE:10",
          username: "AA:BB:CC:DD:EE:50",
          password: "",
          profile: {
            profileName: "plan_bad",
            rateLimit: "BAD",
            sessionTimeout: "3600s",
          },
          ipAddress: "10.5.50.50",
          macAddress: "aa:bb:cc:dd:ee:50",
        }),
      /invalid rate-limit syntax/
    );
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);

    const transportLoginErr = new FakeRouterOSTransport();
    transportLoginErr.write = async (command: string, params?: string[]) => {
      transportLoginErr.commands.push({ command, params });
      if (command === "/ip/hotspot/active/login") {
        throw new Error("router connection reset");
      }
      return [];
    };
    const clientLoginErr = new MikrotikHotspot(credentials, transportLoginErr);
    await assert.rejects(
      () =>
        clientLoginErr.transferHotspotSession({
          previousUsername: "AA:BB:CC:DD:EE:10",
          username: "AA:BB:CC:DD:EE:51",
          password: "",
          ipAddress: "10.5.50.51",
          macAddress: "aa:bb:cc:dd:ee:51",
        }),
      /router connection reset/
    );
    assert.equal(transportLoginErr.connectCalls, 1);
    assert.equal(transportLoginErr.closeCalls, 1);
  });

  test("getActiveUsers maps RouterOS active records and returns empty array on error", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/ip/hotspot/active/print", [
      {
        ".id": "*1",
        user: "alice",
        address: "192.168.88.10",
        "mac-address": "aa:bb:cc:dd:ee:ff",
        "bytes-in": "512",
        "bytes-out": "1024",
        uptime: "12m",
      },
    ]);
    const client = new MikrotikHotspot(credentials, transport);

    const active = await client.getActiveUsers();
    assert.deepEqual(active, [
      {
        sessionId: "*1",
        username: "alice",
        ipAddress: "192.168.88.10",
        macAddress: "aa:bb:cc:dd:ee:ff",
        bytesIn: 512,
        bytesOut: 1024,
        uptime: "12m",
      },
    ]);

    transport.writeError = new Error("timeout");
    const fallback = await client.getActiveUsers();
    assert.deepEqual(fallback, []);
  });

  test("formatters format session timeout", () => {
    assert.equal(formatSessionTimeout(2), "7200s");
    assert.equal(formatSessionTimeout(0.5), "1800s");
  });

  test("listInterfaces returns Ethernet and wireless interfaces with running state, bridge membership, and auto-detected WAN", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/print", [
      { ".id": "*1", name: "ether1", type: "ether", running: "true" },
      { ".id": "*2", name: "ether2", type: "ether", running: "true" },
      { ".id": "*3", name: "ether3", type: "ether", running: "false" },
      { ".id": "*4", name: "wlan1", type: "wlan", running: "true" },
      { ".id": "*5", name: "bridge-local", type: "bridge", running: "true" },
      { ".id": "*6", name: "wg-majal", type: "wg", running: "true" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*B1", interface: "ether2", bridge: "bridge-local" },
      { ".id": "*B2", interface: "ether3", bridge: "bridge-wan" },
    ]);
    transport.responses.set("/ip/route/print", [
      {
        ".id": "*R1",
        "dst-address": "0.0.0.0/0",
        gateway: "192.168.1.1",
        "immediate-gw": "192.168.1.1%ether1",
        disabled: "false",
      },
      {
        ".id": "*R2",
        "dst-address": "10.0.0.0/24",
        gateway: "ether2",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/dhcp-client/print", [
      {
        ".id": "*D1",
        interface: "bridge-wan",
        status: "bound",
        disabled: "false",
      },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const interfaces = await client.listInterfaces();

    assert.deepEqual(interfaces, [
      {
        name: "ether1",
        type: "ether",
        running: true,
        isWan: true,
        currentBridge: null,
      },
      {
        name: "ether2",
        type: "ether",
        running: true,
        isWan: false,
        currentBridge: "bridge-local",
      },
      {
        name: "ether3",
        type: "ether",
        running: false,
        isWan: true,
        currentBridge: "bridge-wan",
      },
      {
        name: "wlan1",
        type: "wlan",
        running: true,
        isWan: false,
        currentBridge: null,
      },
    ]);
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
  });

  test("listInterfaces handles ECMP immediate-gw, prefers active default routes over inactive backups, and traces PPPoE/VLAN to physical ports", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/print", [
      { ".id": "*1", name: "ether1", type: "ether", running: "true" },
      { ".id": "*2", name: "ether2", type: "ether", running: "true" },
      { ".id": "*3", name: "ether3", type: "ether", running: "true" },
      { ".id": "*4", name: "ether4", type: "ether", running: "true" },
      { ".id": "*5", name: "wlan1", type: "wlan", running: "true" },
      { ".id": "*6", name: "pppoe-wan", type: "pppoe-out", running: "true" },
      { ".id": "*7", name: "vlan-wan", type: "vlan", running: "true" },
    ]);
    transport.responses.set("/interface/bridge/port/print", []);
    transport.responses.set("/ip/route/print", [
      {
        ".id": "*R1",
        "dst-address": "0.0.0.0/0",
        "immediate-gw": "192.168.1.1%ether1,192.168.2.1%pppoe-wan",
        active: "true",
        disabled: "false",
      },
      {
        ".id": "*R2",
        "dst-address": "0.0.0.0/0",
        "immediate-gw": "10.0.0.1%ether3",
        active: "false",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/dhcp-client/print", []);
    transport.responses.set("/interface/pppoe-client/print", [
      {
        ".id": "*PP1",
        name: "pppoe-wan",
        interface: "vlan-wan",
        disabled: "false",
      },
    ]);
    transport.responses.set("/interface/vlan/print", [
      {
        ".id": "*VL1",
        name: "vlan-wan",
        interface: "ether2",
        disabled: "false",
      },
      {
        ".id": "*VL2",
        name: "vlan-disabled",
        interface: "ether4",
        disabled: "true",
      },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const interfaces = await client.listInterfaces();

    assert.deepEqual(interfaces, [
      {
        name: "ether1",
        type: "ether",
        running: true,
        isWan: true,
        currentBridge: null,
      },
      {
        name: "ether2",
        type: "ether",
        running: true,
        isWan: true,
        currentBridge: null,
      },
      {
        name: "ether3",
        type: "ether",
        running: true,
        isWan: false,
        currentBridge: null,
      },
      {
        name: "ether4",
        type: "ether",
        running: true,
        isWan: false,
        currentBridge: null,
      },
      {
        name: "wlan1",
        type: "wlan",
        running: true,
        isWan: false,
        currentBridge: null,
      },
    ]);
  });

  test("configureHotspot builds bridge, IP, DHCP, NAT, hotspot, walled garden, login.html, and Anti-Share from scratch", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP2", interface: "ether2", bridge: "bridge-old" },
    ]);
    transport.responses.set("/file/print", [
      { ".id": "*F0", name: "flash/hotspot", type: "directory" },
    ]);
    transport.responses.set("/ip/hotspot/user/profile/print", [
      { ".id": "*UP0", name: "default", "shared-users": "unlimited" },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const result = await client.configureHotspot({
      routerId: "r-123",
      ports: ["ether2", "wlan1"],
      antiShare: true,
      portalDomain: "https://wifi.majal.test/",
      apiDomain: "https://api.majal.test",
    });

    assert.deepEqual(result, {
      bridgeName: "bridge-majal-hotspot",
      subnet: "10.5.50.0/24",
      ports: ["ether2", "wlan1"],
      antiShare: true,
    });

    const findCmds = (cmd: string) =>
      transport.commands.filter((c) => c.command === cmd);

    assert.equal(findCmds("/interface/bridge/add").length, 1);
    assert.deepEqual(findCmds("/interface/bridge/add")[0].params, [
      "=name=bridge-majal-hotspot",
      "=comment=majal-hotspot",
    ]);
    assert.deepEqual(
      findCmds("/interface/bridge/port/remove").map((c) => c.params),
      [["=.id=*BP2"]]
    );
    assert.deepEqual(
      findCmds("/interface/bridge/port/add").map((c) => c.params),
      [
        [
          "=bridge=bridge-majal-hotspot",
          "=interface=ether2",
          "=comment=majal-hotspot",
        ],
        [
          "=bridge=bridge-majal-hotspot",
          "=interface=wlan1",
          "=comment=majal-hotspot",
        ],
      ]
    );
    assert.deepEqual(findCmds("/ip/address/add")[0].params, [
      "=address=10.5.50.1/24",
      "=interface=bridge-majal-hotspot",
      "=network=10.5.50.0",
      "=comment=majal-hotspot",
    ]);
    assert.deepEqual(findCmds("/ip/pool/add")[0].params, [
      "=name=majal-hotspot-pool",
      "=ranges=10.5.50.2-10.5.50.254",
    ]);
    assert.deepEqual(findCmds("/ip/dhcp-server/network/add")[0].params, [
      "=address=10.5.50.0/24",
      "=gateway=10.5.50.1",
      "=dns-server=10.5.50.1,8.8.8.8",
      "=comment=majal-hotspot",
    ]);
    assert.deepEqual(findCmds("/ip/dhcp-server/add")[0].params, [
      "=name=majal-hotspot-dhcp",
      "=interface=bridge-majal-hotspot",
      "=address-pool=majal-hotspot-pool",
      "=disabled=no",
    ]);
    assert.deepEqual(findCmds("/ip/firewall/nat/add")[0].params, [
      "=chain=srcnat",
      "=src-address=10.5.50.0/24",
      "=action=masquerade",
      "=comment=majal-hotspot-nat",
    ]);
    assert.deepEqual(findCmds("/ip/hotspot/profile/add")[0].params, [
      "=name=majal-hotspot",
      "=hotspot-address=10.5.50.1",
      "=html-directory=flash/hotspot",
      "=login-by=http-chap,http-pap,mac",
    ]);
    assert.deepEqual(findCmds("/ip/hotspot/add")[0].params, [
      "=name=majal-hotspot",
      "=interface=bridge-majal-hotspot",
      "=address-pool=majal-hotspot-pool",
      "=profile=majal-hotspot",
      "=disabled=no",
    ]);
    assert.deepEqual(
      findCmds("/ip/hotspot/walled-garden/add").map((c) => c.params),
      [
        [
          "=dst-host=wifi.majal.test",
          "=action=allow",
          "=comment=majal-hotspot",
        ],
        ["=dst-host=api.majal.test", "=action=allow", "=comment=majal-hotspot"],
        ["=dst-host=*.paystack.com", "=action=allow", "=comment=majal-hotspot"],
        ["=dst-host=*.paystack.co", "=action=allow", "=comment=majal-hotspot"],
        ["=dst-host=*.bachs.io", "=action=allow", "=comment=majal-hotspot"],
      ]
    );
    assert.deepEqual(
      findCmds("/ip/hotspot/walled-garden/ip/add").map((c) => c.params),
      [
        [
          "=dst-host=wifi.majal.test",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=api.majal.test",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=checkout.paystack.com",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=js.paystack.co",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=standard.paystack.co",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=api.paystack.co",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        [
          "=dst-host=checkout.bachs.io",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        ["=dst-host=api.bachs.io", "=action=accept", "=comment=majal-hotspot"],
        [
          "=dst-host=sandbox-checkout.bachs.io",
          "=action=accept",
          "=comment=majal-hotspot",
        ],
        ["=dst-host=bachs.io", "=action=accept", "=comment=majal-hotspot"],
      ]
    );
    const fileAdd = findCmds("/file/add")[0];
    assert.ok(fileAdd);
    assert.equal(fileAdd.params?.[0], "=name=flash/hotspot/login.html");
    assert.ok(
      fileAdd.params?.[1].includes(
        "https://wifi.majal.test/?routerId=r-123&router=$(identity)&mac=$(mac)&ip=$(ip)"
      )
    );
    assert.deepEqual(findCmds("/ip/hotspot/user/profile/set")[0].params, [
      "=.id=*UP0",
      "=shared-users=1",
    ]);
    assert.deepEqual(findCmds("/ip/firewall/mangle/add")[0].params, [
      "=chain=postrouting",
      "=out-interface=bridge-majal-hotspot",
      "=action=change-ttl",
      "=new-ttl=set:1",
      "=passthrough=yes",
      "=comment=majal-anti-share-ttl",
    ]);
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
  });

  test("configureHotspot is idempotent on re-run, detaches unchecked ports, and removes mangle rule when Anti-Share is disabled", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP2", interface: "ether2", bridge: "bridge-majal-hotspot" },
      { ".id": "*BP4", interface: "wlan1", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/address/print", [
      {
        ".id": "*IP1",
        address: "10.5.50.1/24",
        interface: "bridge-majal-hotspot",
      },
    ]);
    transport.responses.set("/ip/pool/print", [
      {
        ".id": "*PL1",
        name: "majal-hotspot-pool",
        ranges: "10.5.50.2-10.5.50.254",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/network/print", [
      {
        ".id": "*DN1",
        address: "10.5.50.0/24",
        gateway: "10.5.50.1",
        "dns-server": "10.5.50.1,8.8.8.8",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/print", [
      {
        ".id": "*DS1",
        name: "majal-hotspot-dhcp",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/firewall/nat/print", [
      {
        ".id": "*NAT1",
        chain: "srcnat",
        "src-address": "10.5.50.0/24",
        action: "masquerade",
        comment: "majal-hotspot-nat",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      {
        ".id": "*HP1",
        name: "majal-hotspot",
        "hotspot-address": "10.5.50.1",
        "html-directory": "hotspot",
        "login-by": "http-chap,http-pap,mac",
      },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      { ".id": "*WG1", "dst-host": "wifi.majal.test", action: "allow" },
      { ".id": "*WG2", "dst-host": "*.paystack.com", action: "allow" },
      { ".id": "*WG3", "dst-host": "*.paystack.co", action: "allow" },
      { ".id": "*WG4", "dst-host": "*.bachs.io", action: "allow" },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/ip/print", [
      { ".id": "*WGI1", "dst-host": "wifi.majal.test", action: "accept" },
      { ".id": "*WGI2", "dst-host": "checkout.paystack.com", action: "accept" },
      { ".id": "*WGI3", "dst-host": "js.paystack.co", action: "accept" },
      { ".id": "*WGI4", "dst-host": "standard.paystack.co", action: "accept" },
      { ".id": "*WGI5", "dst-host": "api.paystack.co", action: "accept" },
      { ".id": "*WGI6", "dst-host": "checkout.bachs.io", action: "accept" },
      { ".id": "*WGI7", "dst-host": "api.bachs.io", action: "accept" },
      {
        ".id": "*WGI8",
        "dst-host": "sandbox-checkout.bachs.io",
        action: "accept",
      },
      { ".id": "*WGI9", "dst-host": "bachs.io", action: "accept" },
    ]);
    transport.responses.set("/file/print", [
      { ".id": "*F1", name: "hotspot/login.html", contents: "old" },
    ]);
    transport.responses.set("/ip/firewall/mangle/print", [
      {
        ".id": "*M1",
        chain: "postrouting",
        "out-interface": "bridge-majal-hotspot",
        action: "change-ttl",
        "new-ttl": "set:1",
        comment: "majal-anti-share-ttl",
      },
    ]);
    transport.responses.set("/ip/hotspot/user/profile/print", [
      { ".id": "*UP0", name: "default", "shared-users": "1" },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    await client.configureHotspot({
      routerId: "r-123",
      ports: ["wlan1"],
      antiShare: false,
      portalDomain: "wifi.majal.test",
      apiDomain: "wifi.majal.test",
    });

    const cmds = transport.commands.map((c) => c.command);
    assert.ok(!cmds.includes("/interface/bridge/add"));
    assert.ok(!cmds.includes("/interface/bridge/port/add"));
    assert.ok(!cmds.includes("/ip/address/add"));
    assert.ok(!cmds.includes("/ip/pool/add"));
    assert.ok(!cmds.includes("/ip/dhcp-server/network/add"));
    assert.ok(!cmds.includes("/ip/dhcp-server/add"));
    assert.ok(!cmds.includes("/ip/firewall/nat/add"));
    assert.ok(!cmds.includes("/ip/hotspot/profile/add"));
    assert.ok(!cmds.includes("/ip/hotspot/profile/set"));
    assert.ok(!cmds.includes("/ip/hotspot/add"));
    assert.ok(!cmds.includes("/ip/hotspot/walled-garden/add"));
    assert.ok(!cmds.includes("/ip/hotspot/walled-garden/ip/add"));
    assert.ok(!cmds.includes("/ip/firewall/mangle/add"));
    assert.ok(!cmds.includes("/file/add"));

    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/interface/bridge/port/remove")
        .map((c) => c.params),
      [["=.id=*BP2"]]
    );
    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/firewall/mangle/remove")
        .map((c) => c.params),
      [["=.id=*M1"]]
    );
    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/hotspot/user/profile/set")
        .map((c) => c.params),
      [["=.id=*UP0", "=shared-users=unlimited"]]
    );
    const fileSet = transport.commands.find((c) => c.command === "/file/set");
    assert.ok(fileSet);
    assert.equal(fileSet?.params?.[0], "=.id=*F1");
    assert.ok(
      fileSet?.params?.[1].includes("https://wifi.majal.test/?routerId=r-123")
    );
  });

  test("configureHotspot updates existing hotspot profile when login-by is missing mac", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP1", interface: "ether2", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/address/print", [
      {
        ".id": "*IP1",
        address: "10.5.50.1/24",
        interface: "bridge-majal-hotspot",
      },
    ]);
    transport.responses.set("/ip/pool/print", [
      {
        ".id": "*PL1",
        name: "majal-hotspot-pool",
        ranges: "10.5.50.2-10.5.50.254",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/network/print", [
      {
        ".id": "*DN1",
        address: "10.5.50.0/24",
        gateway: "10.5.50.1",
        "dns-server": "10.5.50.1,8.8.8.8",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/print", [
      {
        ".id": "*DS1",
        name: "majal-hotspot-dhcp",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/firewall/nat/print", [
      {
        ".id": "*NAT1",
        chain: "srcnat",
        "src-address": "10.5.50.0/24",
        action: "masquerade",
        comment: "majal-hotspot-nat",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      {
        ".id": "*HP1",
        name: "majal-hotspot",
        "hotspot-address": "10.5.50.1",
        "html-directory": "hotspot",
        "login-by": "http-chap,http-pap",
      },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      { ".id": "*WG1", "dst-host": "wifi.majal.test", action: "allow" },
      { ".id": "*WG2", "dst-host": "*.paystack.com", action: "allow" },
      { ".id": "*WG3", "dst-host": "*.paystack.co", action: "allow" },
      { ".id": "*WG4", "dst-host": "*.bachs.io", action: "allow" },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/ip/print", [
      { ".id": "*WGI1", "dst-host": "wifi.majal.test", action: "accept" },
      { ".id": "*WGI2", "dst-host": "checkout.paystack.com", action: "accept" },
      { ".id": "*WGI3", "dst-host": "js.paystack.co", action: "accept" },
      { ".id": "*WGI4", "dst-host": "standard.paystack.co", action: "accept" },
      { ".id": "*WGI5", "dst-host": "api.paystack.co", action: "accept" },
      { ".id": "*WGI6", "dst-host": "checkout.bachs.io", action: "accept" },
      { ".id": "*WGI7", "dst-host": "api.bachs.io", action: "accept" },
      {
        ".id": "*WGI8",
        "dst-host": "sandbox-checkout.bachs.io",
        action: "accept",
      },
      { ".id": "*WGI9", "dst-host": "bachs.io", action: "accept" },
    ]);
    transport.responses.set("/file/print", [
      { ".id": "*F1", name: "hotspot/login.html", contents: "old" },
    ]);
    transport.responses.set("/ip/firewall/mangle/print", []);
    transport.responses.set("/ip/hotspot/user/profile/print", [
      { ".id": "*UP0", name: "default", "shared-users": "unlimited" },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    await client.configureHotspot({
      routerId: "r-123",
      ports: ["ether2"],
      antiShare: false,
      portalDomain: "wifi.majal.test",
      apiDomain: "wifi.majal.test",
    });

    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/hotspot/profile/set")
        .map((c) => c.params),
      [
        [
          "=.id=*HP1",
          "=hotspot-address=10.5.50.1",
          "=html-directory=hotspot",
          "=login-by=http-chap,http-pap,mac",
        ],
      ]
    );
  });

  test("configureHotspot re-enables disabled NAT and walled-garden entries instead of skipping or duplicating them", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP1", interface: "ether2", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/address/print", [
      {
        ".id": "*IP1",
        address: "10.5.50.1/24",
        interface: "bridge-majal-hotspot",
      },
    ]);
    transport.responses.set("/ip/pool/print", [
      {
        ".id": "*PL1",
        name: "majal-hotspot-pool",
        ranges: "10.5.50.2-10.5.50.254",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/network/print", [
      {
        ".id": "*DN1",
        address: "10.5.50.0/24",
        gateway: "10.5.50.1",
        "dns-server": "10.5.50.1,8.8.8.8",
      },
    ]);
    transport.responses.set("/ip/dhcp-server/print", [
      {
        ".id": "*DS1",
        name: "majal-hotspot-dhcp",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/firewall/nat/print", [
      {
        ".id": "*NAT1",
        chain: "srcnat",
        "src-address": "10.5.50.0/24",
        action: "masquerade",
        comment: "majal-hotspot-nat",
        disabled: "true",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      {
        ".id": "*HP1",
        name: "majal-hotspot",
        "hotspot-address": "10.5.50.1",
        "html-directory": "hotspot",
        "login-by": "http-chap,http-pap,mac",
      },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        "address-pool": "majal-hotspot-pool",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      {
        ".id": "*WG1",
        "dst-host": "wifi.majal.test",
        action: "allow",
        disabled: "true",
      },
      {
        ".id": "*WG2",
        "dst-host": "*.paystack.com",
        action: "allow",
        disabled: "false",
      },
      {
        ".id": "*WG3",
        "dst-host": "*.paystack.co",
        action: "allow",
        disabled: "false",
      },
      {
        ".id": "*WG4",
        "dst-host": "*.bachs.io",
        action: "allow",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/ip/print", [
      {
        ".id": "*WGI1",
        "dst-host": "wifi.majal.test",
        action: "accept",
        disabled: "true",
      },
      {
        ".id": "*WGI2",
        "dst-host": "checkout.paystack.com",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI3",
        "dst-host": "js.paystack.co",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI4",
        "dst-host": "standard.paystack.co",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI5",
        "dst-host": "api.paystack.co",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI6",
        "dst-host": "checkout.bachs.io",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI7",
        "dst-host": "api.bachs.io",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI8",
        "dst-host": "sandbox-checkout.bachs.io",
        action: "accept",
        disabled: "false",
      },
      {
        ".id": "*WGI9",
        "dst-host": "bachs.io",
        action: "accept",
        disabled: "false",
      },
    ]);
    transport.responses.set("/file/print", [
      { ".id": "*F1", name: "hotspot/login.html", contents: "old" },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    await client.configureHotspot({
      routerId: "r-123",
      ports: ["ether2"],
      antiShare: false,
      portalDomain: "wifi.majal.test",
      apiDomain: "wifi.majal.test",
    });

    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/firewall/nat/set")
        .map((c) => c.params),
      [
        [
          "=.id=*NAT1",
          "=chain=srcnat",
          "=src-address=10.5.50.0/24",
          "=action=masquerade",
          "=disabled=no",
        ],
      ]
    );
    assert.deepEqual(
      transport.commands.filter((c) => c.command === "/ip/firewall/nat/add"),
      []
    );
    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/hotspot/walled-garden/set")
        .map((c) => c.params),
      [["=.id=*WG1", "=disabled=no"]]
    );
    assert.deepEqual(
      transport.commands.filter(
        (c) => c.command === "/ip/hotspot/walled-garden/add"
      ),
      []
    );
    assert.deepEqual(
      transport.commands
        .filter((c) => c.command === "/ip/hotspot/walled-garden/ip/set")
        .map((c) => c.params),
      [["=.id=*WGI1", "=disabled=no"]]
    );
    assert.deepEqual(
      transport.commands.filter(
        (c) => c.command === "/ip/hotspot/walled-garden/ip/add"
      ),
      []
    );
  });

  test("inspectReadiness queries system resource, hotspot bridge/ports, walled garden/profile, and login.html", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/system/resource/print", [
      { "board-name": "hAP ax^2", version: "7.16.2 (stable)" },
    ]);
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP1", interface: "ether2", bridge: "bridge-majal-hotspot" },
      { ".id": "*BP2", interface: "wlan1", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      {
        ".id": "*HP1",
        name: "majal-hotspot",
        "html-directory": "flash/hotspot",
        "login-by": "http-chap,http-pap,mac",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      { ".id": "*WG1", "dst-host": "wifi.majal.test", action: "allow" },
      { ".id": "*WG2", "dst-host": "api.majal.test", action: "allow" },
      { ".id": "*WG3", "dst-host": "*.paystack.com", action: "allow" },
      { ".id": "*WG4", "dst-host": "*.paystack.co", action: "allow" },
      { ".id": "*WG5", "dst-host": "*.bachs.io", action: "allow" },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/ip/print", [
      { ".id": "*WGI1", "dst-host": "wifi.majal.test", action: "accept" },
      { ".id": "*WGI2", "dst-host": "api.majal.test", action: "accept" },
      { ".id": "*WGI3", "dst-host": "checkout.paystack.com", action: "accept" },
      { ".id": "*WGI4", "dst-host": "js.paystack.co", action: "accept" },
      { ".id": "*WGI5", "dst-host": "standard.paystack.co", action: "accept" },
      { ".id": "*WGI6", "dst-host": "api.paystack.co", action: "accept" },
      { ".id": "*WGI7", "dst-host": "checkout.bachs.io", action: "accept" },
      { ".id": "*WGI8", "dst-host": "api.bachs.io", action: "accept" },
      {
        ".id": "*WGI9",
        "dst-host": "sandbox-checkout.bachs.io",
        action: "accept",
      },
      { ".id": "*WGI10", "dst-host": "bachs.io", action: "accept" },
    ]);
    transport.responses.set("/file/print", [
      {
        ".id": "*F1",
        name: "flash/hotspot/login.html",
        contents:
          '<html><script>window.location.href="https://wifi.majal.test/?routerId=r-123&mac=$(mac)";</script></html>',
      },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const inspection = await client.inspectReadiness({
      routerId: "r-123",
      portalDomain: "https://wifi.majal.test",
      apiDomain: "https://api.majal.test",
      expectedPorts: ["ether2", "wlan1"],
    });

    assert.equal(inspection.boardModel, "hAP ax^2");
    assert.equal(inspection.routerOsVersion, "7.16.2 (stable)");
    assert.equal(inspection.hotspot.passed, true);
    assert.match(inspection.hotspot.detail, /bridge-majal-hotspot/);
    assert.equal(inspection.redirect.passed, true);
    assert.match(inspection.redirect.detail, /flash\/hotspot/);
    assert.equal(inspection.loginPage.passed, true);
    assert.match(inspection.loginPage.detail, /wifi\.majal\.test/);
    assert.equal(transport.connectCalls, 1);
    assert.equal(transport.closeCalls, 1);
  });

  test("inspectReadiness reports granular failures for missing hotspot ports, walled garden/html-directory, and mismatched login.html", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/system/resource/print", [
      { "board-name": "RB750Gr3", version: "7.15.3 (stable)" },
    ]);
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP1", interface: "ether2", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      { ".id": "*HP1", name: "majal-hotspot", "html-directory": "" },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      { ".id": "*WG1", "dst-host": "wifi.majal.test", action: "allow" },
    ]);
    transport.responses.set("/file/print", [
      {
        ".id": "*F1",
        name: "hotspot/login.html",
        contents: "https://other.example.com/?routerId=wrong-id",
      },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const inspection = await client.inspectReadiness({
      routerId: "r-123",
      portalDomain: "wifi.majal.test",
      apiDomain: "api.majal.test",
      expectedPorts: ["ether2", "wlan1"],
    });

    assert.equal(inspection.boardModel, "RB750Gr3");
    assert.equal(inspection.routerOsVersion, "7.15.3 (stable)");
    assert.equal(inspection.hotspot.passed, false);
    assert.match(inspection.hotspot.detail, /wlan1/);
    assert.equal(inspection.redirect.passed, false);
    assert.match(inspection.redirect.detail, /html-directory|api\.majal\.test/);
    assert.equal(inspection.loginPage.passed, false);
    assert.match(inspection.loginPage.detail, /login\.html/);
  });

  test("inspectReadiness fails redirect check when hotspot profile login-by omits mac", async () => {
    const transport = new FakeRouterOSTransport();
    transport.responses.set("/system/resource/print", [
      { "board-name": "hAP ax^2", version: "7.16.2 (stable)" },
    ]);
    transport.responses.set("/interface/bridge/print", [
      { ".id": "*BR1", name: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/interface/bridge/port/print", [
      { ".id": "*BP1", interface: "ether2", bridge: "bridge-majal-hotspot" },
    ]);
    transport.responses.set("/ip/hotspot/print", [
      {
        ".id": "*HS1",
        name: "majal-hotspot",
        interface: "bridge-majal-hotspot",
        profile: "majal-hotspot",
        disabled: "false",
      },
    ]);
    transport.responses.set("/ip/hotspot/profile/print", [
      {
        ".id": "*HP1",
        name: "majal-hotspot",
        "html-directory": "flash/hotspot",
        "login-by": "http-chap,http-pap",
      },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/print", [
      { ".id": "*WG1", "dst-host": "wifi.majal.test", action: "allow" },
      { ".id": "*WG2", "dst-host": "*.paystack.com", action: "allow" },
      { ".id": "*WG3", "dst-host": "*.paystack.co", action: "allow" },
      { ".id": "*WG4", "dst-host": "*.bachs.io", action: "allow" },
    ]);
    transport.responses.set("/ip/hotspot/walled-garden/ip/print", [
      { ".id": "*WGI1", "dst-host": "wifi.majal.test", action: "accept" },
      { ".id": "*WGI2", "dst-host": "checkout.paystack.com", action: "accept" },
      { ".id": "*WGI3", "dst-host": "js.paystack.co", action: "accept" },
      { ".id": "*WGI4", "dst-host": "standard.paystack.co", action: "accept" },
      { ".id": "*WGI5", "dst-host": "api.paystack.co", action: "accept" },
      { ".id": "*WGI6", "dst-host": "checkout.bachs.io", action: "accept" },
      { ".id": "*WGI7", "dst-host": "api.bachs.io", action: "accept" },
      {
        ".id": "*WGI8",
        "dst-host": "sandbox-checkout.bachs.io",
        action: "accept",
      },
      { ".id": "*WGI9", "dst-host": "bachs.io", action: "accept" },
    ]);
    transport.responses.set("/file/print", [
      {
        ".id": "*F1",
        name: "flash/hotspot/login.html",
        contents: "https://wifi.majal.test/?routerId=r-123&mac=$(mac)",
      },
    ]);

    const client = new MikrotikHotspot(credentials, transport);
    const inspection = await client.inspectReadiness({
      routerId: "r-123",
      portalDomain: "wifi.majal.test",
      expectedPorts: ["ether2"],
    });

    assert.equal(inspection.hotspot.passed, true);
    assert.equal(inspection.redirect.passed, false);
    assert.match(inspection.redirect.detail, /mac/);
    assert.equal(inspection.loginPage.passed, true);
  });
});

describe("createDefaultHotspotClientFactory - Startup Selection", () => {
  const creds: HotspotCredentials = {
    host: "10.250.0.5",
    port: 8728,
    username: "admin",
    password: "secret",
  };

  test("selects FakeHotspot when MOCK_MIKROTIK is true", () => {
    const factory = createDefaultHotspotClientFactory({
      MOCK_MIKROTIK: "true",
    });
    const client = factory(creds);
    assert.ok(client instanceof FakeHotspot);
  });

  test("selects MikrotikHotspot when MOCK_MIKROTIK is not true and freezes decision at creation time", () => {
    const env: NodeJS.ProcessEnv = {};
    const factory = createDefaultHotspotClientFactory(env);
    env.MOCK_MIKROTIK = "true";

    const client = factory(creds);
    assert.ok(client instanceof MikrotikHotspot);
  });
});

describe("FakeHotspot - MAC Login & Upsert Contract", () => {
  test("configureHotspot enables mac login-by for inspectReadiness and reports failure when mac is removed", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.configureHotspot({
      routerId: "r-123",
      ports: ["ether2"],
      antiShare: true,
      portalDomain: "wifi.majal.test",
    });

    const passing = await fakeHotspot.inspectReadiness({
      routerId: "r-123",
      portalDomain: "wifi.majal.test",
      expectedPorts: ["ether2"],
    });
    assert.equal(passing.redirect.passed, true);

    fakeHotspot.hotspotState!.loginBy = "http-chap,http-pap";
    const failing = await fakeHotspot.inspectReadiness({
      routerId: "r-123",
      portalDomain: "wifi.majal.test",
      expectedPorts: ["ether2"],
    });
    assert.equal(failing.redirect.passed, false);
    assert.match(failing.redirect.detail, /mac/);
  });

  test("upgradeHotspotSession updates profile/user, evicts previousUsername, and handles ip vs no-ip state", async () => {
    const fakeHotspot = new FakeHotspot();
    fakeHotspot.users.set("legacy_tok", {
      username: "legacy_tok",
      password: "legacy_tok",
      profile: "trial_10m",
      disabled: false,
    });
    fakeHotspot.seedActiveSession({
      sessionId: "*old-legacy",
      username: "legacy_tok",
      ipAddress: "10.5.50.70",
      macAddress: "",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "2m",
    });

    await fakeHotspot.upgradeHotspotSession({
      profileName: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:70",
      password: "",
      previousUsername: "legacy_tok",
      ipAddress: "10.5.50.70",
      macAddress: "aa:bb:cc:dd:ee:70",
    });

    assert.equal(fakeHotspot.connectCount, 1);
    assert.equal(fakeHotspot.disconnectCount, 1);
    assert.equal(fakeHotspot.users.has("legacy_tok"), false);
    assert.deepEqual(fakeHotspot.profiles.get("plan_1h"), {
      name: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
    });
    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:70"), {
      username: "AA:BB:CC:DD:EE:70",
      password: "",
      profile: "plan_1h",
      disabled: false,
    });
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:70");
    assert.equal(active[0].ipAddress, "10.5.50.70");
    assert.equal(active[0].macAddress, "aa:bb:cc:dd:ee:70");

    await fakeHotspot.upgradeHotspotSession({
      profileName: "plan_2h",
      rateLimit: "20M/20M",
      sessionTimeout: "7200s",
      username: "AA:BB:CC:DD:EE:70",
      password: "",
    });

    assert.equal(fakeHotspot.connectCount, 2);
    assert.equal(fakeHotspot.disconnectCount, 2);
    assert.equal(fakeHotspot.rateLimits.get("AA:BB:CC:DD:EE:70"), "20M/20M");
    assert.equal(
      fakeHotspot.users.get("AA:BB:CC:DD:EE:70")?.profile,
      "plan_2h"
    );
  });

  test("transferHotspotSession evicts previous user and active session and provisions replacement user", async () => {
    const fakeHotspot = new FakeHotspot();
    fakeHotspot.users.set("AA:BB:CC:DD:EE:10", {
      username: "AA:BB:CC:DD:EE:10",
      password: "",
      profile: "plan_1h",
      disabled: false,
    });
    fakeHotspot.seedActiveSession({
      sessionId: "*active-10",
      username: "AA:BB:CC:DD:EE:10",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:10",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "1m",
    });

    await fakeHotspot.transferHotspotSession({
      previousUsername: "AA:BB:CC:DD:EE:10",
      username: "AA:BB:CC:DD:EE:20",
      password: "",
      profile: {
        profileName: "plan_2h",
        rateLimit: "15M/15M",
        sessionTimeout: "7200s",
      },
      ipAddress: "10.5.50.20",
      macAddress: "aa:bb:cc:dd:ee:20",
    });

    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:10"), false);
    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:20"), {
      username: "AA:BB:CC:DD:EE:20",
      password: "",
      profile: "plan_2h",
      disabled: false,
    });
    assert.deepEqual(fakeHotspot.profiles.get("plan_2h"), {
      name: "plan_2h",
      rateLimit: "15M/15M",
      sessionTimeout: "7200s",
    });
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:20");
    assert.equal(active[0].ipAddress, "10.5.50.20");
  });

  test("transferHotspotSession handles planless transfer with default profile and propagates configured errors", async () => {
    const fakeHotspot = new FakeHotspot();
    fakeHotspot.users.set("tok_planless", {
      username: "tok_planless",
      password: "tok_planless",
      profile: "default",
      disabled: false,
    });
    fakeHotspot.seedActiveSession({
      sessionId: "*active-planless",
      username: "tok_planless",
      ipAddress: "10.5.50.11",
      macAddress: "",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "1m",
    });

    await fakeHotspot.transferHotspotSession({
      previousUsername: "tok_planless",
      username: "AA:BB:CC:DD:EE:21",
      password: "",
      ipAddress: "10.5.50.21",
      macAddress: "aa:bb:cc:dd:ee:21",
    });

    assert.equal(fakeHotspot.users.has("tok_planless"), false);
    assert.deepEqual(fakeHotspot.users.get("AA:BB:CC:DD:EE:21"), {
      username: "AA:BB:CC:DD:EE:21",
      password: "",
      profile: "default",
      disabled: false,
    });
    assert.equal(fakeHotspot.profiles.size, 0);

    fakeHotspot.setOperationError(
      "transferHotspotSession",
      new Error("Tunnel down")
    );
    await assert.rejects(
      () =>
        fakeHotspot.transferHotspotSession({
          previousUsername: "AA:BB:CC:DD:EE:21",
          username: "AA:BB:CC:DD:EE:22",
          password: "",
          ipAddress: "10.5.50.22",
          macAddress: "aa:bb:cc:dd:ee:22",
        }),
      /Tunnel down/
    );
  });

  test("reconnectHotspotSession replaces stale active session when disconnectBeforeLogin is true and honors setOperationError", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:10",
      password: "",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:10",
    });
    await fakeHotspot.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:10",
      password: "",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:10",
    });
    assert.equal(fakeHotspot.activeSessions.size, 1);

    await fakeHotspot.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:10",
      password: "",
      ipAddress: "10.5.50.25",
      macAddress: "aa:bb:cc:dd:ee:10",
      disconnectBeforeLogin: true,
    });

    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:10");
    assert.equal(active[0].ipAddress, "10.5.50.25");

    fakeHotspot.setOperationError(
      "reconnectHotspotSession",
      new Error("router offline")
    );
    await assert.rejects(
      () =>
        fakeHotspot.reconnectHotspotSession({
          username: "AA:BB:CC:DD:EE:10",
          password: "",
          ipAddress: "10.5.50.30",
        }),
      /router offline/
    );
  });

  test("provisionHotspotSession replaces stale active session when disconnectBeforeLogin is true", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.provisionHotspotSession({
      profileName: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:08",
      password: "",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:08",
    });

    await fakeHotspot.provisionHotspotSession({
      profileName: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:08",
      password: "",
      ipAddress: "10.5.50.88",
      macAddress: "aa:bb:cc:dd:ee:08",
      disconnectBeforeLogin: true,
    });

    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].username, "AA:BB:CC:DD:EE:08");
    assert.equal(active[0].ipAddress, "10.5.50.88");
  });

  test("revokeHotspotSession removes active sessions, users, and rateLimits and honors setOperationError", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.provisionHotspotSession({
      profileName: "plan_1h",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "AA:BB:CC:DD:EE:20",
      password: "",
      ipAddress: "10.5.50.20",
      macAddress: "aa:bb:cc:dd:ee:20",
    });
    fakeHotspot.rateLimits.set("AA:BB:CC:DD:EE:20", "10M/10M");

    await fakeHotspot.revokeHotspotSession("AA:BB:CC:DD:EE:20");

    assert.equal(fakeHotspot.users.has("AA:BB:CC:DD:EE:20"), false);
    assert.equal(fakeHotspot.rateLimits.has("AA:BB:CC:DD:EE:20"), false);
    assert.equal(fakeHotspot.activeSessions.size, 0);

    fakeHotspot.setOperationError(
      "revokeHotspotSession",
      new Error("revoke failed")
    );
    await assert.rejects(
      () => fakeHotspot.revokeHotspotSession("AA:BB:CC:DD:EE:20"),
      /revoke failed/
    );
  });

  test("FakeHotspot enforces connect/disconnect lifecycle and setConnectError across all 5 deepened transitions", async () => {
    const okFake = new FakeHotspot();
    await okFake.provisionHotspotSession({
      profileName: "p1",
      rateLimit: "5M/5M",
      sessionTimeout: "3600s",
      username: "u1",
      password: "",
      ipAddress: "10.5.50.1",
    });
    assert.equal(okFake.connectCount, 1);
    assert.equal(okFake.disconnectCount, 1);
    assert.equal(okFake.connected, false);

    okFake.reset();
    okFake.setConnectError(new Error("dial tcp timeout"));

    const calls: Array<() => Promise<void>> = [
      () =>
        okFake.provisionHotspotSession({
          profileName: "p1",
          rateLimit: "5M/5M",
          sessionTimeout: "3600s",
          username: "u1",
          password: "",
        }),
      () =>
        okFake.upgradeHotspotSession({
          profileName: "p1",
          rateLimit: "5M/5M",
          sessionTimeout: "3600s",
          username: "u1",
          password: "",
        }),
      () =>
        okFake.transferHotspotSession({
          previousUsername: "u0",
          username: "u1",
          password: "",
        }),
      () =>
        okFake.reconnectHotspotSession({
          username: "u1",
          password: "",
          ipAddress: "10.5.50.2",
        }),
      () => okFake.revokeHotspotSession("u1"),
    ];

    for (const call of calls) {
      await assert.rejects(call, /dial tcp timeout/);
    }
    assert.equal(okFake.connectCount, 5);
    assert.equal(okFake.disconnectCount, 0);
  });

  test("FakeHotspot does not overwrite existing profile on subsequent transitions", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.provisionHotspotSession({
      profileName: "plan_shared",
      rateLimit: "5M/5M",
      sessionTimeout: "3600s",
      username: "u1",
      password: "",
    });
    await fakeHotspot.upgradeHotspotSession({
      profileName: "plan_shared",
      rateLimit: "50M/50M",
      sessionTimeout: "9999s",
      username: "u1",
      password: "",
    });
    await fakeHotspot.transferHotspotSession({
      previousUsername: "u1",
      username: "u2",
      password: "",
      profile: {
        profileName: "plan_shared",
        rateLimit: "100M/100M",
        sessionTimeout: "1234s",
      },
    });
    assert.deepEqual(fakeHotspot.profiles.get("plan_shared"), {
      name: "plan_shared",
      rateLimit: "5M/5M",
      sessionTimeout: "3600s",
    });
  });

  test("FakeHotspot no-IP upgradeHotspotSession sets rateLimits only when user has an active session", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.upgradeHotspotSession({
      profileName: "plan_10m",
      rateLimit: "10M/10M",
      sessionTimeout: "3600s",
      username: "offline_user",
      password: "",
    });
    assert.equal(fakeHotspot.rateLimits.has("offline_user"), false);

    fakeHotspot.seedActiveSession({
      sessionId: "*active-online",
      username: "online_user",
      ipAddress: "10.5.50.42",
      macAddress: "aa:bb:cc:dd:ee:42",
      bytesIn: 0,
      bytesOut: 0,
      uptime: "1m",
    });
    await fakeHotspot.upgradeHotspotSession({
      profileName: "plan_20m",
      rateLimit: "20M/20M",
      sessionTimeout: "3600s",
      username: "online_user",
      password: "",
    });
    assert.equal(fakeHotspot.rateLimits.get("online_user"), "20M/20M");
  });

  test("FakeHotspot upsertActiveSession enforces shared-users=1 across different IPs when disconnectBeforeLogin is false", async () => {
    const fakeHotspot = new FakeHotspot();
    await fakeHotspot.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:55",
      password: "",
      ipAddress: "10.5.50.10",
      macAddress: "aa:bb:cc:dd:ee:55",
    });
    await fakeHotspot.reconnectHotspotSession({
      username: "AA:BB:CC:DD:EE:55",
      password: "",
      ipAddress: "10.5.50.20",
      macAddress: "aa:bb:cc:dd:ee:55",
      disconnectBeforeLogin: false,
    });
    const active = await fakeHotspot.getActiveUsers();
    assert.equal(active.length, 1);
    assert.equal(active[0].ipAddress, "10.5.50.10");
  });
});
