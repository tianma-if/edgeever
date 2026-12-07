export * from "./index";
export { MinimalImapClient, type ImapConnectionConfig, type ImapFetchedMessage } from "./providers/email-imap/imap-client";
export { createEmailImapProvider, emailImapProvider, type EmailImapProviderOptions } from "./providers/email-imap/index";

import { createUniversalConnectorRegistry } from "./index";
import type { ConnectorRegistry } from "./registry";
import { emailImapProvider } from "./providers/email-imap/index";

/**
 * Desktop (Electron/Node) connector registry including TCP-capable providers such as Email IMAP.
 */
export const createNodeConnectorRegistry = (): ConnectorRegistry =>
  createUniversalConnectorRegistry().registerProvider(emailImapProvider);
