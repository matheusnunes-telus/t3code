import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  update: vi.fn(),
  close: vi.fn(),
  run: vi.fn(),
}));
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    toastManager: {
      ...actual.toastManager,
      add: mocks.add as never,
      update: mocks.update as never,
      close: mocks.close as never,
    },
  };
});
vi.mock(import("@t3tools/client-runtime/state/runtime"), async (original) => ({
  ...(await original()),
  runAtomCommand: mocks.run as never,
}));

import {
  closeSignedOutToast,
  isSignedOut,
  showSignedOutToast,
  signInToProvider,
} from "./providerSignIn";

const environmentId = EnvironmentId.make("local");
const provider: ServerProvider = {
  instanceId: ProviderInstanceId.make("claudeWork"),
  driver: ProviderDriverKind.make("claudeAgent"),
  displayName: "Work Claude",
  enabled: true,
  installed: true,
  version: "2.1.0",
  status: "error",
  auth: { status: "unauthenticated" },
  checkedAt: "2026-11-23T00:00:00Z",
  models: [],
  skills: [],
  slashCommands: [],
};

beforeEach(() => {
  closeSignedOutToast(environmentId, provider);
  vi.clearAllMocks();
  mocks.add.mockReturnValue("toast-1");
});

it("offers the browser login only for an enabled, signed-out Claude", () => {
  expect(isSignedOut(provider)).toBe(true);
  expect(isSignedOut({ ...provider, enabled: false })).toBe(false);
  expect(isSignedOut({ ...provider, auth: { status: "unknown" } })).toBe(false);
  expect(isSignedOut({ ...provider, driver: ProviderDriverKind.make("codex") })).toBe(false);
});

it("keeps one toast per instance", () => {
  showSignedOutToast(environmentId, provider);
  showSignedOutToast(environmentId, provider);
  expect(mocks.add).toHaveBeenCalledTimes(1);
  expect(mocks.add.mock.calls[0]?.[0]).toMatchObject({
    title: "Work Claude signed you out",
    timeout: 0,
    actionProps: { children: "Sign in" },
  });
});

it("closes the toast and confirms once the login worked", async () => {
  showSignedOutToast(environmentId, provider);
  mocks.run.mockResolvedValue(AsyncResult.success({ signedIn: true }));
  await signInToProvider(environmentId, provider);
  expect(mocks.close).toHaveBeenCalledWith("toast-1");
  expect(mocks.add).toHaveBeenLastCalledWith({
    type: "success",
    title: "Work Claude is signed in again",
  });
});

it("stays quiet when a newer click took over", async () => {
  showSignedOutToast(environmentId, provider);
  mocks.run.mockResolvedValue(AsyncResult.success({ signedIn: false }));
  await signInToProvider(environmentId, provider);
  expect(mocks.close).not.toHaveBeenCalled();
  expect(mocks.add).toHaveBeenCalledTimes(1);
});

it("offers Sign in again when the login fails, unless the toast was dismissed", async () => {
  showSignedOutToast(environmentId, provider);
  mocks.run.mockResolvedValue(AsyncResult.failure(Cause.fail(new Error("It timed out."))));
  await signInToProvider(environmentId, provider);
  expect(mocks.update).toHaveBeenLastCalledWith(
    "toast-1",
    expect.objectContaining({
      description: "It timed out.",
      actionProps: expect.objectContaining({ children: "Sign in" }),
    }),
  );

  mocks.update.mockClear();
  mocks.run.mockImplementation(async () => {
    mocks.add.mock.calls[0]?.[0].onRemove();
    return AsyncResult.failure(Cause.fail(new Error("It timed out.")));
  });
  await signInToProvider(environmentId, provider);
  expect(mocks.update).toHaveBeenCalledTimes(1);
});
