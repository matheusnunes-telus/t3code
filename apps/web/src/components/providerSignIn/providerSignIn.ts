import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";

import { formatProviderDriverKindLabel } from "../../providerModels";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import { toastManager } from "../ui/toast";

/** Instances whose CLI login the server can run in the browser, without a terminal. */
export const supportsBrowserSignIn = (provider: ServerProvider) =>
  provider.driver === "claudeAgent" && provider.enabled && provider.installed;

export const isSignedOut = (provider: ServerProvider) =>
  supportsBrowserSignIn(provider) && provider.auth.status === "unauthenticated";

const providerName = (provider: ServerProvider) =>
  provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver);

const toastKey = (environmentId: EnvironmentId, provider: ServerProvider) =>
  `${environmentId}\u0000${provider.instanceId}`;

type ToastId = ReturnType<typeof toastManager.add>;
const openToasts = new Map<string, ToastId>();

function presentToast(
  environmentId: EnvironmentId,
  provider: ServerProvider,
  content: { readonly title: string; readonly description: string; readonly action: string },
): void {
  const key = toastKey(environmentId, provider);
  const options = {
    type: "warning" as const,
    title: content.title,
    description: content.description,
    timeout: 0,
    actionProps: {
      children: content.action,
      onClick: () => void signInToProvider(environmentId, provider),
    },
  };
  const open = openToasts.get(key);
  if (open !== undefined) {
    toastManager.update(open, options);
    return;
  }
  const toastId: ToastId = toastManager.add({
    ...options,
    onRemove: () => {
      if (openToasts.get(key) === toastId) openToasts.delete(key);
    },
  });
  openToasts.set(key, toastId);
}

export function signedOutNotice(provider: ServerProvider) {
  const name = providerName(provider);
  return {
    title: `${name} signed you out`,
    description: `Chats using ${name} will fail until you sign in again in the browser.`,
  };
}

/** One lasting toast per instance, like the Jira and Google Cloud ones. */
export function showSignedOutToast(environmentId: EnvironmentId, provider: ServerProvider): void {
  presentToast(environmentId, provider, { ...signedOutNotice(provider), action: "Sign in" });
}

export function closeSignedOutToast(environmentId: EnvironmentId, provider: ServerProvider): void {
  const key = toastKey(environmentId, provider);
  const open = openToasts.get(key);
  if (open === undefined) return;
  openToasts.delete(key);
  toastManager.close(open);
}

/** Opens the CLI's browser login on the environment's machine and reports how it ended. */
export async function signInToProvider(
  environmentId: EnvironmentId,
  provider: ServerProvider,
): Promise<void> {
  const name = providerName(provider);
  presentToast(environmentId, provider, {
    title: `Signing in to ${name}`,
    description: "Finish in the browser.",
    action: "Open again",
  });
  const result = await runAtomCommand(
    appAtomRegistry,
    serverEnvironment.signInProvider,
    { environmentId, input: { instanceId: provider.instanceId } },
    { label: `Sign in to ${name}`, reportFailure: false },
  );
  if (result._tag === "Success") {
    // A newer click took over; that attempt reports instead.
    if (!result.value.signedIn) return;
    closeSignedOutToast(environmentId, provider);
    toastManager.add({ type: "success", title: `${name} is signed in again` });
    return;
  }
  // A dismissed toast stays dismissed.
  if (isAtomCommandInterrupted(result) || !openToasts.has(toastKey(environmentId, provider))) {
    return;
  }
  const error = squashAtomCommandFailure(result);
  presentToast(environmentId, provider, {
    title: signedOutNotice(provider).title,
    description: error instanceof Error ? error.message : "The sign-in did not finish.",
    action: "Sign in",
  });
}
