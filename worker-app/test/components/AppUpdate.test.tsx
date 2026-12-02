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
  fetchNewVersion,
  useUpdateOnForeground,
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
  const createdAt = new Date(2026, 11, 2, 9, 5);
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

test("coming back to the app looks for a new version", async () => {
  const listeners: ((s: string) => void)[] = [];
  const remove = jest.fn();
  const spy = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, fn) => {
      listeners.push(fn as (s: string) => void);
      return { remove };
    });
  const { unmount } = await renderHook(() => useUpdateOnForeground());
  listeners[0]("background");
  expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  listeners[0]("active");
  expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  await unmount();
  expect(remove).toHaveBeenCalled();
  spy.mockRestore();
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
    createdAt: new Date(2026, 11, 2, 21, 26),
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
