import { isClientAheadOfInstance } from "@edgeever/shared/mobile-native";
import { isManagedCloudOrigin } from "./mobile-cloud-account";

export type MobileClientAheadCopy = {
  clientAheadOfCloudInstance: string;
  clientAheadOfInstanceCloudflare: string;
  clientAheadOfInstanceDocker: string;
  clientAheadOfInstanceUnknown: string;
};

/** Resolves the client-ahead-of-instance banner text, distinguishing EdgeEver Cloud from self-hosted instances. */
export const resolveMobileClientAheadNotice = ({
  clientVersion,
  copy,
  edition,
  instanceUrl,
  instanceVersion,
  isCloudSession,
  runtime,
}: {
  clientVersion: string;
  copy: MobileClientAheadCopy;
  edition?: string | null;
  instanceUrl?: string | null;
  instanceVersion?: string | null;
  isCloudSession?: boolean;
  runtime?: string | null;
}): string | undefined => {
  if (!isClientAheadOfInstance(clientVersion, instanceVersion)) return undefined;
  if (isCloudSession || edition === "cloud" || isManagedCloudOrigin(instanceUrl)) {
    return copy.clientAheadOfCloudInstance;
  }
  if (runtime === "cloudflare-workers") return copy.clientAheadOfInstanceCloudflare;
  if (runtime === "self-hosted-bun") return copy.clientAheadOfInstanceDocker;
  return copy.clientAheadOfInstanceUnknown;
};
