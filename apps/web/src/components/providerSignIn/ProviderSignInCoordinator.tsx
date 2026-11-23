import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { primaryServerProvidersAtom, serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  closeSignedOutToast,
  isSignedOut,
  showSignedOutToast,
  signedOutNotice,
} from "./providerSignIn";

/** A returning window checks the login again, but not more often than this. */
const RECHECK_GAP_MS = 30_000;

/**
 * Raises one lasting toast when a background check finds a provider signed out, plus a desktop
 * notification when T3 isn't in front. The toast closes once the login works again.
 */
export function ProviderSignInCoordinator() {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null ? null : (
    <SignedOutToasts key={environmentId} environmentId={environmentId} />
  );
}

function SignedOutToasts({ environmentId }: { environmentId: EnvironmentId }) {
  const providers = useAtomValue(primaryServerProvidersAtom);
  const promptEnabled = useClientSettings((settings) => settings.signInPromptEnabled);
  const canSignIn = useAtomValue(serverEnvironment.signInProvider.permissionAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    label: "Check provider sign-in",
    reportFailure: false,
  });
  const announced = useRef(new Map<string, ServerProvider>());
  const lastCheck = useRef(0);
  const active = promptEnabled && canSignIn;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the toast and the desktop notification live outside React and follow the server's provider checks.
  useEffect(() => {
    const current = new Map(providers.map((provider) => [provider.instanceId as string, provider]));
    for (const [instanceId, provider] of announced.current) {
      const now = current.get(instanceId);
      // A check that could not tell ("unknown") says nothing new about the login.
      if (active && now !== undefined && (isSignedOut(now) || now.auth.status === "unknown")) {
        continue;
      }
      announced.current.delete(instanceId);
      closeSignedOutToast(environmentId, provider);
    }
    if (!active) return;
    for (const provider of providers) {
      // Shown once per sign-out; a dismissed toast stays dismissed until the login comes back.
      if (!isSignedOut(provider) || announced.current.has(provider.instanceId)) continue;
      announced.current.set(provider.instanceId, provider);
      showSignedOutToast(environmentId, provider);
      if (
        !document.hasFocus() &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        const notice = signedOutNotice(provider);
        const notification = new Notification(notice.title, { body: notice.description });
        notification.addEventListener("click", () => window.focus());
      }
    }
  }, [providers, active, environmentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- returning to the window is when a login fixed in a terminal shows up; it rechecks only while signed out.
  useEffect(() => {
    if (!active) return;
    const signedOut = providers.filter(isSignedOut);
    if (signedOut.length === 0) return;
    const recheck = () => {
      if (Date.now() - lastCheck.current < RECHECK_GAP_MS) return;
      lastCheck.current = Date.now();
      for (const { instanceId } of signedOut) {
        void refreshProviders({ environmentId, input: { instanceId, refreshModels: true } });
      }
    };
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [providers, active, environmentId, refreshProviders]);

  return null;
}
