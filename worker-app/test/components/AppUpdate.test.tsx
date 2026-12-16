import {
  act,
  render,
  renderHook,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { AppState, Platform } from "react-native";
import { AppVersion, UpdateBanner } from "../../src/components/AppUpdate";
import {
  AWAY_MS,
  CHECK_EVERY_MS,
  FRESH_MS,
  fetchNewVersion,
  useBackgroundUpdates,
  versionLine,
} from "../../src/lib/appUpdates";
import { updates } from "../mocks/expo-updates";

jest.mock("expo-router", () => require("../mocks/expo-router"));

beforeEach(() => {
  updates.isEnabled = true;
  updates.isUpdatePending = false;
  updates.running = { isEmbeddedLaunch: true };
  updates.checkForUpdateAsync
    .mockReset()
    .mockResolvedValue({ isAvailable: false });
  updates.fetchUpdateAsync.mockReset().mockResolvedValue({ isNew: true });
  updates.reloadAsync.mockReset().mockResolvedValue(undefined);
});

afterAll(() => {
  updates.isEnabled = false;
});

test("the version line says which copy of the app this is", () => {
  expect(versionLine({ isEmbeddedLaunch: true, channel: "production" })).toBe(
    "Installed version · production",
  );
  const createdAt = new Date("2026-12-02T03:35:00Z") // 09:05 in India;
  expect(
    versionLine({
      isEmbeddedLaunch: false,
      updateId: "01a238a6-7c94-7b68",
      createdAt,
      channel: "preview",
    }),
  ).toBe("Update 2 Dec 09:05 · 01a238a6 · preview");
  expect(
    versionLine({ isEmbeddedLaunch: false, updateId: "abcdef123456" }),
  ).toBe("Update · abcdef12");
  updates.isEnabled = false;
  expect(versionLine({ isEmbeddedLaunch: true })).toBe("Development build");
});

test("the web app updates itself, so it only names itself and never checks", async () => {
  const os = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "web", configurable: true });
  try {
    expect(versionLine({ isEmbeddedLaunch: false })).toBe(
      "Web app · updates itself when opened",
    );
    expect(await fetchNewVersion()).toBe(false);
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, "OS", { value: os, configurable: true });
  }
});

test("a new version is downloaded; no signal is quiet", async () => {
  updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true });
  expect(await fetchNewVersion()).toBe(true);
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
  expect(await fetchNewVersion()).toBe(false);
  updates.checkForUpdateAsync.mockRejectedValueOnce(new Error("offline"));
  expect(await fetchNewVersion()).toBe(false);
});

/** Renders the background-updates hook with AppState under the test's control. */
async function backgroundUpdates() {
  const listeners: ((s: string) => void)[] = [];
  const remove = jest.fn();
  const spy = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, fn) => {
      listeners.push(fn as (s: string) => void);
      return { remove };
    });
  const hook = await renderHook(() => useBackgroundUpdates());
  const to = async (state: string) => {
    await act(async () => listeners[0](state));
  };
  /** Expo finished downloading a version. */
  const downloaded = async () => {
    updates.isUpdatePending = true;
    await hook.rerender({});
  };
  return { ...hook, to, downloaded, remove, spy };
}

describe("background updates", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("coming back to the app looks for a new version", async () => {
    const h = await backgroundUpdates();
    await h.to("background");
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
    await h.to("active");
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    await h.unmount();
    expect(h.remove).toHaveBeenCalled();
    h.spy.mockRestore();
  });

  test("an open app looks again every half hour, never in the background", async () => {
    const was = Object.getOwnPropertyDescriptor(AppState, "currentState")!;
    const setState = (value: string) =>
      Object.defineProperty(AppState, "currentState", {
        value,
        configurable: true,
      });
    setState("active");
    const h = await backgroundUpdates();
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    setState("background");
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    await h.unmount();
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    Object.defineProperty(AppState, "currentState", was);
    h.spy.mockRestore();
  });

  test("a version that lands just after opening starts at once", async () => {
    const h = await backgroundUpdates();
    await act(async () => jest.advanceTimersByTime(FRESH_MS - 1000));
    await h.downloaded();
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    // Restarting already: nothing asks twice.
    await h.to("background");
    await act(async () => jest.advanceTimersByTime(AWAY_MS));
    await h.to("active");
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    h.spy.mockRestore();
  });

  test("a version that lands while someone works waits for them", async () => {
    const h = await backgroundUpdates();
    await act(async () => jest.advanceTimersByTime(FRESH_MS + 1000));
    await h.downloaded();
    // A quick trip out (the camera, a call) keeps the form.
    await h.to("inactive");
    await h.to("background");
    await act(async () => jest.advanceTimersByTime(AWAY_MS - 1000));
    await h.to("active");
    expect(updates.reloadAsync).not.toHaveBeenCalled();
    // Back after a long time away: start the new version before anything else.
    await h.to("background");
    await act(async () => jest.advanceTimersByTime(AWAY_MS));
    await h.to("active");
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    h.spy.mockRestore();
  });

  test("back after a long time away, a version found then starts at once", async () => {
    const h = await backgroundUpdates();
    await act(async () => jest.advanceTimersByTime(FRESH_MS + 1000));
    await h.to("background");
    await act(async () => jest.advanceTimersByTime(AWAY_MS));
    await h.to("active");
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    await h.downloaded();
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    h.spy.mockRestore();
  });

  test("a failed restart can be tried again; nothing starts by itself on the web", async () => {
    updates.reloadAsync.mockRejectedValueOnce(new Error("busy"));
    const h = await backgroundUpdates();
    await h.downloaded();
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    await act(async () => undefined);
    await h.to("background");
    await act(async () => jest.advanceTimersByTime(AWAY_MS));
    await h.to("active");
    expect(updates.reloadAsync).toHaveBeenCalledTimes(2);
    h.spy.mockRestore();

    updates.isUpdatePending = false;
    updates.isEnabled = false;
    const w = await backgroundUpdates();
    await w.downloaded();
    expect(updates.reloadAsync).toHaveBeenCalledTimes(2);
    w.spy.mockRestore();
  });
});

test("once a new version is downloaded, a tap restarts into it", async () => {
  await render(<UpdateBanner />);
  expect(screen.queryByTestId("update-restart")).toBeNull();
  updates.isUpdatePending = true;
  await render(<UpdateBanner />);
  await userEvent.press(screen.getByTestId("update-restart"));
  expect(updates.reloadAsync).toHaveBeenCalled();
});

test("More shows the version and can check for updates", async () => {
  updates.running = {
    isEmbeddedLaunch: false,
    updateId: "01a238a6-xxxx",
    createdAt: new Date("2026-12-02T15:56:00Z"),
    channel: "production",
  };
  await render(<AppVersion />);
  expect(
    screen.getByText("Update 2 Dec 21:26 · 01a238a6 · production"),
  ).toBeTruthy();
  await userEvent.press(screen.getByText("Check for updates"));
  expect(await screen.findByText("This is the newest version.")).toBeTruthy();

  updates.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true });
  await userEvent.press(screen.getByText("Check for updates"));
  expect(screen.queryByText("This is the newest version.")).toBeNull();

  updates.isUpdatePending = true;
  await render(<AppVersion />);
  expect(screen.queryByText("Check for updates")).toBeNull();
  await userEvent.press(screen.getByText("Restart to update"));
  expect(updates.reloadAsync).toHaveBeenCalled();
});

test("a development build shows no update buttons", async () => {
  updates.isEnabled = false;
  await render(<AppVersion />);
  expect(screen.getByText("Development build")).toBeTruthy();
  expect(screen.queryByText("Check for updates")).toBeNull();
  await act(async () => undefined);
});
