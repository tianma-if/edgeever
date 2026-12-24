export * from "./index";

import { createUniversalConnectorRegistry, type CreateConnectorRegistryOptions } from "./index";
import type { ConnectorRegistry } from "./registry";

/**
 * Desktop (Electron/Node) connector registry factory.
 * Ships empty in the open-source core; desktop extensions or commercial packs
 * register TCP/Node-capable providers via options or ConnectorRegistry methods.
 */
export const createNodeConnectorRegistry = (
  options: CreateConnectorRegistryOptions = {},
): ConnectorRegistry => createUniversalConnectorRegistry(options);
