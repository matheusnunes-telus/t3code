// Context tags are runtime singletons; drivers need multiple instances.
import type {
  ProviderConsumeResetCreditOutcome,
  AcpRegistryListSessionsResult,
  AcpRegistryListProvidersResult,
  AcpRegistryOperationError,
  AcpRegistrySetProviderInput,
  ModelSelection,
  ProviderDriverKind,
  ResolvedProviderInstanceEnvironment,
  ProviderInstanceId,
  ProviderRuntimeModeLimit,
  ServerProvider,
  ServerProviderWorkspaceSnapshot,
  TextGenerationError,
} from "@t3tools/contracts";
import type * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";

import type * as ProviderAdapter from "./ProviderAdapter.ts";
import type { ProviderAuthController } from "./auth.ts";
import type { ProviderDriverError } from "./errors.ts";
import type { ManagedServerProvider } from "./snapshot.ts";
import type { ProviderTextGeneration } from "./textGeneration.ts";
import type { ProviderUsageReader } from "./usage.ts";

export interface ProviderDriverMetadata {
  readonly displayName: string;
  /** Unlabeled snapshots leave displayName out instead of reporting this one. */
  readonly snapshotOmitsDisplayName?: boolean;
  /** Defaults to true; false rejects multiple instances of a global resource. */
  readonly supportsMultipleInstances?: boolean;
  readonly hasDefaultInstance?: boolean;
}

export type ProviderWorkspaceSnapshot = ServerProvider &
  Pick<ServerProviderWorkspaceSnapshot, "slashCommandsPending" | "optionDescriptors"> & {
    /** Set only when the directory's catalog differs from the machine snapshot's. */
    readonly workspaceModels?: ServerProviderWorkspaceSnapshot["models"];
    /** The directory's catalog could not be read, so keep the models found before. */
    readonly workspaceModelsPending?: boolean;
  };

/** One tool call a connector agent made, with the tool's raw reply. */
export interface ConnectorAgentToolResult {
  readonly tool: string;
  readonly input: unknown;
  readonly isError: boolean;
  readonly text: string;
}

export interface ConnectorAgentRun {
  readonly operation: string;
  readonly prompt: string;
  readonly modelSelection: ModelSelection;
  /** Tool name prefixes it may call, such as `mcp__atlassian`; nothing else runs. */
  readonly toolPrefixes: ReadonlyArray<string>;
  /**
   * The only MCP servers the run loads, by name, as in `.mcp.json`. Each one keeps the login
   * the account saved for that name. Left out, every server and connector the account has loads.
   */
  readonly mcpServers?: Readonly<Record<string, unknown>>;
  /** JSON Schema for its final answer, when the caller needs one. */
  readonly outputSchema?: unknown;
  readonly timeoutMs?: number;
}

export interface ConnectorAgentResult {
  readonly toolResults: ReadonlyArray<ConnectorAgentToolResult>;
  /** The structured answer when `outputSchema` was given, otherwise its last text. */
  readonly output: unknown;
  /** The account's connector tools this run could see, to tell "not connected" from failures. */
  readonly availableTools: ReadonlyArray<string>;
  readonly mcpServers: ReadonlyArray<{ readonly name: string; readonly status: string }>;
}

/**
 * Runs the provider's own agent with the account's connectors (such as claude.ai's Atlassian
 * one), so the server can reach services it holds no credentials for. Tool replies come back
 * raw so callers can parse them in code instead of having the model copy them out.
 */
export interface ConnectorAgent {
  readonly run: (
    request: ConnectorAgentRun,
  ) => Effect.Effect<ConnectorAgentResult, TextGenerationError>;
  /**
   * Runs the account's browser login for one MCP server, adding the server to the account
   * first when it has none by that name. It ends once the login is saved, or fails.
   */
  readonly signIn?: (input: {
    readonly name: string;
    readonly url: string;
    /** Called with the sign-in page, in case no browser tab opened for it. */
    readonly onUrl: (url: string) => Effect.Effect<void>;
  }) => Effect.Effect<void, TextGenerationError>;
}

export interface ProviderInstance {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly continuationIdentity: ProviderContinuationIdentity;
  readonly displayName: string | undefined;
  readonly accentColor?: string | undefined;
  readonly enabled: boolean;
  readonly snapshot: ManagedServerProvider;
  readonly snapshotForCwd?: (
    cwd: string,
  ) => Effect.Effect<ProviderWorkspaceSnapshot, ProviderDriverError>;
  /**
   * Modes this instance offers that cannot run in `cwd`. Must stay cheap: clients ask whenever a
   * mode picker opens, so read configuration and never start the provider.
   */
  readonly runtimeModeLimitsForCwd?: (
    cwd: string,
  ) => Effect.Effect<ReadonlyArray<ProviderRuntimeModeLimit>>;
  /**
   * Cwds whose workspace skills or models may have changed. The registry rescans only cwds already
   * requested. The stream must end when the instance is torn down.
   */
  readonly workspaceRescans?: Stream.Stream<string>;
  readonly refreshModels?: () => Effect.Effect<void, ProviderDriverError>;
  readonly invalidateCaches?: Effect.Effect<void>;
  /** Stops idle processes T3 keeps running from the binary an update is about to replace. */
  readonly beforeUpdate?: Effect.Effect<void>;
  /** Moves a long-lived service onto a newly updated binary before its version is read back. */
  readonly afterUpdate?: Effect.Effect<void, ProviderDriverError>;
  readonly consumeResetCredit?: (
    creditId: string | undefined,
  ) => Effect.Effect<ProviderConsumeResetCreditOutcome, ProviderDriverError>;
  /**
   * Runs the CLI's own browser login on this machine and ends once it is saved. A second call
   * replaces a login still waiting; the replaced one answers false.
   */
  readonly signIn?: Effect.Effect<boolean, ProviderDriverError>;
  readonly orchestrationAdapter: ProviderAdapter.ProviderAdapterV2["Service"];
  readonly textGeneration: ProviderTextGeneration;
  readonly connectorAgent?: ConnectorAgent;
  /** Its text generation can investigate a checkout read-only, which review guides need. */
  readonly investigatesCheckout?: boolean;
  readonly auth?: ProviderAuthController;
  readonly acpSessionManagement?: {
    readonly listSessions: (input: {
      readonly cwd: string;
      readonly cursor?: string;
    }) => Effect.Effect<AcpRegistryListSessionsResult, AcpRegistryOperationError>;
    readonly logout: (cwd: string) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly deleteSession: (input: {
      readonly cwd: string;
      readonly sessionId: string;
    }) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly listProviders: (
      cwd: string,
    ) => Effect.Effect<AcpRegistryListProvidersResult, AcpRegistryOperationError>;
    readonly setProvider: (
      input: Omit<AcpRegistrySetProviderInput, "instanceId" | "projectId"> & {
        readonly cwd: string;
      },
    ) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly disableProvider: (input: {
      readonly cwd: string;
      readonly providerId: string;
    }) => Effect.Effect<void, AcpRegistryOperationError>;
  };
}

export interface ProviderContinuationIdentity {
  readonly driverKind: ProviderDriverKind;
  readonly continuationKey: string;
}

export function defaultProviderContinuationIdentity(input: {
  readonly driverKind: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
}): ProviderContinuationIdentity {
  return {
    driverKind: input.driverKind,
    continuationKey: `${input.driverKind}:instance:${input.instanceId}`,
  };
}

export interface ProviderDriverCreateInput<Config> {
  readonly instanceId: ProviderInstanceId;
  readonly displayName: string | undefined;
  readonly accentColor?: string | undefined;
  readonly environment: ResolvedProviderInstanceEnvironment;
  readonly enabled: boolean;
  /**
   * Whether the user lets T3 read this provider's usage files and sign-in. Absent means not
   * allowed. Read it on each probe: it changes without recreating the instance.
   */
  readonly usageAccess?: Effect.Effect<boolean>;
  readonly config: Config;
}

/** create calls with different instanceId/config must share no mutable state. */
export interface ProviderDriver<Config, R = never, UsageR = never> {
  readonly driverKind: ProviderDriverKind;
  readonly metadata: ProviderDriverMetadata;
  // Codec keeps DecodingServices = never; Schema would widen it through AnyProviderDriver.
  readonly configSchema: Schema.Codec<Config, unknown>;
  readonly defaultConfig: () => Config;
  /** Failures become unavailable snapshots; never throw defects. */
  readonly create: (
    input: ProviderDriverCreateInput<Config>,
  ) => Effect.Effect<ProviderInstance, ProviderDriverError, R | Scope.Scope>;
  readonly usage?: ProviderUsageReader<Config, UsageR>;
}

export type AnyProviderDriver<R = never, UsageR = unknown> = ProviderDriver<any, R, UsageR>;

export type ProviderUsageReaderEnv<Driver> =
  Driver extends ProviderDriver<any, any, infer UsageR> ? UsageR : never;
