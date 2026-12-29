import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { SaveSchema } from "@/__generated__";
import streamingApi, {
  type JoinableSession,
} from "@/app/islands/streaming/api";
import { choiceKey, useStreamingStore } from "@/app/islands/streaming/store";
import { saveFixture } from "@/app/utils/assets.fixtures";
import { detailedRomFixture, romFixture } from "@/app/utils/rom.fixtures";

vi.mock("@/app/islands/streaming/api", () => ({
  default: {
    fetchConfig: vi.fn(),
    listJoinableSessions: vi.fn(),
    saveAndExit: vi.fn(),
    saveAndExitKeepalive: vi.fn(),
  },
}));

describe("platformCapabilities disc flags", () => {
  it("maps the backend disc flags to camelCase", () => {
    const store = useStreamingStore();
    store.config = {
      enabled: true,
      emulator_labels: {},
      containers: [
        {
          platform: "dc",
          host: "http://x",
          label: "RetroArch",
          emulator: "retroarch",
          supports_memory_cards: false,
          supports_save_picker: false,
          resumes_from_archive: false,
          supports_live_states: true,
          import_kinds: [],
          capabilities: {
            max_slots: 0,
            has_autosave: true,
            autosave_slot: 10,
            has_memory_card: false,
            supports_disc_swap: true,
            has_manual_disc_swap: false,
          },
        },
      ],
    };
    expect(store.platformCapabilities("dc").supportsDiscSwap).toBe(true);
    expect(store.platformCapabilities("dc").hasManualDiscSwap).toBe(false);
  });

  it("reports no disc swap for an unconfigured platform", () => {
    const store = useStreamingStore();
    expect(store.platformCapabilities("dc").supportsDiscSwap).toBe(false);
  });
});

describe("several emulators for one platform", () => {
  const container = (platform: string, emulator: string) => ({
    platform,
    host: "http://x",
    label: emulator,
    emulator,
    supports_memory_cards: false,
    supports_save_picker: true,
    resumes_from_archive: false,
    supports_live_states: false,
    import_kinds: [],
    capabilities: {
      max_slots: 0,
      has_autosave: false,
      autosave_slot: 0,
      has_memory_card: false,
      supports_disc_swap: false,
      has_manual_disc_swap: false,
    },
  });

  function xboxStore() {
    const store = useStreamingStore();
    store.config = {
      enabled: true,
      emulator_labels: {},
      containers: [
        container("xbox", "xemu"),
        container("dc", "flycast"),
        container("xbox", "xbased"),
      ],
    };
    return store;
  }

  it("lists them all, the first as the platform's default", () => {
    const store = xboxStore();
    const names = store.containersForPlatform("XBOX").map((c) => c.emulator);
    expect(names).toEqual(["xemu", "xbased"]);
    expect(store.containerForPlatform("xbox")?.emulator).toBe("xemu");

    store.config = { ...store.config, enabled: false };
    expect(store.containersForPlatform("xbox")).toEqual([]);
  });

  it("starts a game on the emulator picked, or else last saved with", () => {
    const store = xboxStore();
    const saved = (id: number, emulator: string, day: string) =>
      saveFixture({
        id,
        emulator,
        file_name: `Halo [${emulator}].saves.zip`,
        updated_at: `2026-09-${day}T00:00:00`,
      });
    const rom = (user_saves: SaveSchema[]) =>
      detailedRomFixture({ id: 3, platform_slug: "xbox", user_saves });
    const startsOn = (user_saves: SaveSchema[]) =>
      store.containerForRom(rom(user_saves))?.emulator;
    const saves = [saved(1, "xemu", "14"), saved(2, "xbased", "15")];

    expect(startsOn([])).toBe("xemu");
    expect(startsOn(saves)).toBe("xbased");

    store.pickedEmulators.set(3, choiceKey(container("xbox", "xemu")));
    expect(startsOn(saves)).toBe("xemu");

    store.reset();
    expect(store.pickedEmulators.size).toBe(0);
  });

  it("names none for a gallery record, unless there is one or a pick", () => {
    const store = xboxStore();
    const xbox = romFixture({ id: 3, platform_slug: "xbox" });

    expect(store.containerForRom(xbox)).toBeNull();
    expect(
      store.containerForRom(romFixture({ id: 4, platform_slug: "dc" }))
        ?.emulator,
    ).toBe("flycast");
    store.pickedEmulators.set(3, "gone|");
    expect(store.containerForRom(xbox)).toBeNull();
    store.pickedEmulators.set(3, choiceKey(container("xbox", "xbased")));
    expect(store.containerForRom(xbox)?.emulator).toBe("xbased");
  });
});

describe("emulator labels", () => {
  it("names an emulator by the label the backend ships", () => {
    const store = useStreamingStore();
    store.config = {
      enabled: true,
      containers: [],
      emulator_labels: { play: "Play!" },
    };
    expect(store.emulatorLabel("play")).toBe("Play!");
  });

  it("names an emulator configured in another case", () => {
    const store = useStreamingStore();
    store.config = {
      enabled: true,
      containers: [],
      emulator_labels: { play: "Play!" },
    };
    expect(store.emulatorLabel("Play")).toBe("Play!");
  });

  it("falls back to the id for an emulator it was told nothing about", () => {
    const store = useStreamingStore();
    expect(store.emulatorLabel("snes9x")).toBe("snes9x");
  });

  it("falls back to the id for one named like an object's own members", () => {
    const store = useStreamingStore();
    expect(store.emulatorLabel("constructor")).toBe("constructor");
    expect(store.emulatorLabel("__proto__")).toBe("__proto__");
  });
});

describe("joinable sessions", () => {
  const listJoinableSessions =
    streamingApi.listJoinableSessions as unknown as Mock;

  function sessions(romId: number) {
    const session: JoinableSession = {
      container: "ps2-1",
      label: "PCSX2",
      platform: "ps2",
      rom_id: romId,
      rom_name: "Game",
      host_username: "ana",
      claimed_at: "2026-01-01T00:00:00Z",
      platform_id: 1,
      platform_display_name: "PlayStation 2",
      path_cover_small: null,
      path_cover_large: null,
      url_cover: null,
    };
    return { data: { sessions: [session] } };
  }

  beforeEach(() => {
    listJoinableSessions.mockReset();
    listJoinableSessions.mockResolvedValue(sessions(7));
  });

  it("collapses concurrent callers into one request", async () => {
    // A virtualised gallery mounts many action surfaces at once; one request
    // each would be a storm, and the last response to land would win.
    const store = useStreamingStore();

    await Promise.all([
      store.fetchJoinableSessions(),
      store.fetchJoinableSessions(),
      store.fetchJoinableSessions(),
    ]);

    expect(listJoinableSessions).toHaveBeenCalledTimes(1);
    expect(store.joinableForRom(7)?.host_username).toBe("ana");
  });

  it("serves a second caller from the freshness window, and refetches when forced", async () => {
    const store = useStreamingStore();

    await store.fetchJoinableSessions();
    await store.fetchJoinableSessions();
    expect(listJoinableSessions).toHaveBeenCalledTimes(1);

    await store.fetchJoinableSessions(true);
    expect(listJoinableSessions).toHaveBeenCalledTimes(2);
  });

  it("drops a session the caller found to be gone", async () => {
    const store = useStreamingStore();
    await store.fetchJoinableSessions();

    store.forgetJoinableSession(7);

    expect(store.joinableForRom(7)).toBeNull();
  });

  it("asks for nothing once the config says streaming is off", async () => {
    const store = useStreamingStore();
    store.configLoaded = true;

    await store.fetchJoinableSessions(true);

    expect(listJoinableSessions).not.toHaveBeenCalled();
  });

  it("keeps the last known list when a refresh fails", async () => {
    const store = useStreamingStore();
    await store.fetchJoinableSessions();

    listJoinableSessions.mockRejectedValueOnce(new Error("offline"));
    await store.fetchJoinableSessions(true);

    expect(store.joinableForRom(7)?.host_username).toBe("ana");
  });
});

describe("save-and-exit", () => {
  const saveAndExit = streamingApi.saveAndExit as unknown as Mock;
  const saveAndExitKeepalive =
    streamingApi.saveAndExitKeepalive as unknown as Mock;

  beforeEach(() => {
    saveAndExit.mockReset();
    saveAndExitKeepalive.mockReset();
  });

  it("names the claim it saves", async () => {
    saveAndExit.mockResolvedValue({ data: { released: true, saved: true } });

    await useStreamingStore().saveAndExit(
      "ps2",
      0,
      false,
      "ps2-1",
      "2026-01-01T00:00:00Z",
    );

    expect(saveAndExit).toHaveBeenCalledWith(
      "ps2",
      0,
      false,
      "ps2-1",
      "2026-01-01T00:00:00Z",
    );
  });

  it("names the claim it saves on unload", () => {
    saveAndExitKeepalive.mockResolvedValue(new Response());

    useStreamingStore().saveAndExitKeepalive(
      "ps2",
      0,
      "ps2-1",
      "2026-01-01T00:00:00Z",
    );

    expect(saveAndExitKeepalive).toHaveBeenCalledWith(
      "ps2",
      0,
      "ps2-1",
      "2026-01-01T00:00:00Z",
    );
  });
});

describe("config", () => {
  const fetchConfig = streamingApi.fetchConfig as unknown as Mock;

  beforeEach(() => {
    fetchConfig.mockReset();
    fetchConfig.mockResolvedValue({
      data: { enabled: true, containers: [], emulator_labels: {} },
    });
  });

  it("collapses concurrent callers into one request", async () => {
    // App load and the Stream page both ask; two requests could land out of
    // order and leave the older answer in place.
    const store = useStreamingStore();

    await Promise.all([store.fetchConfig(), store.fetchConfig()]);

    expect(fetchConfig).toHaveBeenCalledTimes(1);
    expect(store.config.enabled).toBe(true);
  });

  it("asks again once the earlier request has settled", async () => {
    const store = useStreamingStore();

    await store.fetchConfig();
    await store.fetchConfig();

    expect(fetchConfig).toHaveBeenCalledTimes(2);
  });

  it("asks again after a failed request", async () => {
    const store = useStreamingStore();
    fetchConfig.mockRejectedValueOnce(new Error("offline"));

    await store.fetchConfig();
    await store.fetchConfig();

    expect(fetchConfig).toHaveBeenCalledTimes(2);
    expect(store.config.enabled).toBe(true);
  });

  it("drops a reply asked for before a logout", async () => {
    // The old account's platforms must not land in the next account's config.
    const store = useStreamingStore();
    let answer!: (value: unknown) => void;
    fetchConfig.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const stale = store.fetchConfig();

    store.reset();
    const fresh = store.fetchConfig();
    answer({
      data: {
        enabled: true,
        containers: [{ platform: "n64" }],
        emulator_labels: {},
      },
    });
    await Promise.all([stale, fresh]);

    expect(fetchConfig).toHaveBeenCalledTimes(2);
    expect(store.config.containers).toEqual([]);
  });
});
