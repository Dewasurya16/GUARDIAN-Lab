import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { generateObject } from "ai";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import {
  classifyAndResolveRoute,
  createLanguageModelForTarget,
  executeWithHybridRouter,
  loadHybridRouterConfigFromEnv,
  type HybridRouteDecision,
  type HybridRouterConfig,
  type ModelProviderKind,
  type ModelTarget,
} from "@/lib/ai/hybrid-router";
import type { Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createChildLogger } from "@/lib/logger";
import {
  AuditLogEntrySchema,
  TriageRequestSchema,
  TriageResultSchema,
  normalizeIocValue,
  type AuditLogEntry,
  type DataClassification,
  type IncidentSeverity,
  type IncidentStatus,
  type TriageRequest,
  type TriageResult,
} from "@/lib/schemas/security";
import { analyzeOsintPhishing } from "@/lib/tools/osint-phishing";

export interface PendingApprovalInput {
  incidentId: string;
  actionType: string;
  actionSummary: string;
  targetResource: string;
  riskLevel: IncidentSeverity;
  requestedBy?: string | null;
  payload: Record<string, unknown>;
}

export interface IncidentTriageUpdateInput {
  incidentId: string;
  status: IncidentStatus;
  severity: IncidentSeverity;
  summary: string;
  dataClassification: DataClassification;
}

export interface AgentPersistencePort {
  createPendingApproval(input: PendingApprovalInput): Promise<{ id: string }>;
  updateIncidentAfterTriage(input: IncidentTriageUpdateInput): Promise<void>;
  appendAuditLog(entry: AuditLogEntry): Promise<void>;
}

export interface SynthesizerInput {
  request: TriageRequest;
  osintFindings: OsintPhishingResult[];
  effectiveClassification: DataClassification;
  target: ModelTarget;
}

export interface AgentWorkflowDeps {
  routerConfig?: HybridRouterConfig;
  persistence?: AgentPersistencePort;
  osintTool?: typeof analyzeOsintPhishing;
  modelSynthesizer?: (input: SynthesizerInput) => Promise<TriageResult>;
}

export interface TriageWorkflowOutput {
  incidentId: string | null;
  effectiveClassification: DataClassification;
  escalatedFromPublic: boolean;
  routedProvider: ModelProviderKind;
  routedModel: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  osintFindings: OsintPhishingResult[];
  triageResult: TriageResult;
  approvalId: string | null;
}

const workflowLogger = createChildLogger({ component: "agent-workflow" });

export function createSupabaseAgentPersistence(): AgentPersistencePort {
  return {
    async createPendingApproval(input) {
      const admin = createSupabaseAdminClient();
      const { data, error } = await admin
        .from("approvals")
        .insert({
          incident_id: input.incidentId,
          action_type: input.actionType,
          action_summary: input.actionSummary,
          target_resource: input.targetResource,
          risk_level: input.riskLevel,
          status: "pending",
          requested_by: input.requestedBy ?? null,
          payload: input.payload as Json,
        })
        .select("id")
        .single();

      if (error || !data) {
        throw new Error(`Failed to persist pending approval: ${error?.message ?? "no row returned"}`);
      }

      return { id: data.id };
    },

    async updateIncidentAfterTriage(input) {
      const admin = createSupabaseAdminClient();
      const { error } = await admin
        .from("incidents")
        .update({
          status: input.status,
          severity: input.severity,
          summary: input.summary,
          data_classification: input.dataClassification,
        })
        .eq("id", input.incidentId);

      if (error) {
        throw new Error(`Failed to update incident after triage: ${error.message}`);
      }
    },

    async appendAuditLog(entry) {
      const validated = AuditLogEntrySchema.parse(entry);
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("audit_logs").insert({
        incident_id: validated.incidentId ?? null,
        actor_id: validated.actorId ?? null,
        actor_type: validated.actorType,
        action: validated.action,
        resource_type: validated.resourceType,
        resource_id: validated.resourceId ?? null,
        data_classification: validated.dataClassification,
        model_provider: validated.modelProvider ?? null,
        model_name: validated.modelName ?? null,
        metadata: validated.metadata as Json,
      });

      if (error) {
        throw new Error(`Failed to append audit_logs entry: ${error.message}`);
      }
    },
  };
}

const TriageGraphState = Annotation.Root({
  rawInput: Annotation<unknown>(),
  request: Annotation<TriageRequest | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  inspectionBlob: Annotation<string>({
    reducer: (_prev, next) => next,
    default: () => "",
  }),
  routeDecision: Annotation<HybridRouteDecision | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  osintFindings: Annotation<OsintPhishingResult[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  triageResult: Annotation<TriageResult | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  routedTarget: Annotation<ModelTarget | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  fallbackUsed: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
  fallbackReason: Annotation<string | undefined>({
    reducer: (_prev, next) => next,
    default: () => undefined,
  }),
  approvalId: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

async function defaultModelSynthesizer(
  input: SynthesizerInput,
  routerConfig: HybridRouterConfig,
): Promise<TriageResult> {
  const model = createLanguageModelForTarget(input.target, routerConfig);

  const { object } = await generateObject({
    model,
    schema: TriageResultSchema,
    system: [
      "You are GUARDIANS SOC AI Triage Analyst for an institutional security operations center.",
      "Never suggest raw shell commands. Propose structured, auditable SOC actions only.",
      "Set requiresHumanApproval=true for any active scan, quarantine, or blocking/containment action.",
    ].join(" "),
    prompt: JSON.stringify({
      title: input.request.title,
      description: input.request.description,
      module: input.request.module,
      classification: input.effectiveClassification,
      iocs: input.request.iocs,
      osintFindings: input.osintFindings,
      requestActiveScan: input.request.requestActiveScan,
    }),
  });

  return TriageResultSchema.parse(object);
}

export function buildSecurityTriageGraph(deps: AgentWorkflowDeps = {}) {
  const resolveRouterConfig = () =>
    deps.routerConfig ?? loadHybridRouterConfigFromEnv();
  const persistence = deps.persistence ?? createSupabaseAgentPersistence();
  const osintTool = deps.osintTool ?? analyzeOsintPhishing;

  const graph = new StateGraph(TriageGraphState)
    .addNode("validate_input", async (state) => {
      const parsed = TriageRequestSchema.parse(state.rawInput);
      const normalizedIocs = parsed.iocs.map((ioc) => ({
        ...ioc,
        value: normalizeIocValue(ioc.iocType, ioc.value),
      }));
      const request: TriageRequest = {
        ...parsed,
        iocs: normalizedIocs,
      };

      const inspectionBlob = [
        request.title,
        request.description,
        ...request.iocs.map((ioc) => ioc.value),
      ].join("\n");

      return { request, inspectionBlob };
    })
    .addNode("classify_and_guard", async (state) => {
      if (!state.request) {
        throw new Error("Triage request missing before classification node.");
      }

      const routerConfig = resolveRouterConfig();
      const routeDecision = classifyAndResolveRoute(
        {
          declaredClassification: state.request.declaredClassification,
          contentToInspect: state.inspectionBlob,
        },
        routerConfig,
      );

      // Defense-in-depth: SIEM network_anomaly telemetry is always locked to local Ollama.
      if (
        state.request.module === "network_anomaly" &&
        routeDecision.effectiveClassification !== "internal_sensitive"
      ) {
        const forcedDecision = classifyAndResolveRoute(
          {
            declaredClassification: "internal_sensitive",
            contentToInspect: state.inspectionBlob,
          },
          routerConfig,
        );
        return { routeDecision: forcedDecision };
      }

      return { routeDecision };
    })
    .addNode("enrich_context", async (state) => {
      if (!state.request) {
        return { osintFindings: [] };
      }

      if (state.request.module !== "osint_phishing") {
        return { osintFindings: [] };
      }

      const routerConfig = resolveRouterConfig();
      const osintTargets = state.request.iocs.filter(
        (ioc) => ioc.iocType === "domain" || ioc.iocType === "url" || ioc.iocType === "ip",
      );

      const findings = await Promise.all(
        osintTargets.map((ioc) =>
          osintTool(
            {
              target: ioc.value,
              protectedBrands: state.request?.protectedBrands ?? [],
              includeRdap: true,
              emailHeaders: state.request?.emailHeaders,
            },
            {
              internalDomains: routerConfig.internalDomains,
            },
          ),
        ),
      );

      return { osintFindings: findings };
    })
    .addNode("synthesize_triage", async (state) => {
      if (!state.request || !state.routeDecision) {
        throw new Error("Missing validated request or routing decision.");
      }

      const routerConfig = resolveRouterConfig();
      const effectiveClassification = state.routeDecision.effectiveClassification;

      const execution = await executeWithHybridRouter(
        {
          declaredClassification: state.request.declaredClassification,
          contentToInspect: state.inspectionBlob,
          runWithTarget: async (target) => {
            if (deps.modelSynthesizer) {
              return TriageResultSchema.parse(
                await deps.modelSynthesizer({
                  request: state.request!,
                  osintFindings: state.osintFindings,
                  effectiveClassification,
                  target,
                }),
              );
            }
            return defaultModelSynthesizer(
              {
                request: state.request!,
                osintFindings: state.osintFindings,
                effectiveClassification,
                target,
              },
              routerConfig,
            );
          },
        },
        routerConfig,
      );

      return {
        routeDecision: execution.decision,
        triageResult: execution.value,
        routedTarget: execution.routedTarget,
        fallbackUsed: execution.fallbackUsed,
        fallbackReason: execution.fallbackReason,
      };
    })
    .addNode("create_approval_request", async (state) => {
      if (!state.request || !state.triageResult || !state.routeDecision) {
        throw new Error("Incomplete state entering HITL approval gate.");
      }

      const incidentId = state.request.incidentId;
      if (!incidentId) {
        return { approvalId: null };
      }

      const primaryAction = state.triageResult.recommendedActions.find(
        (action) => action.requiresApproval,
      ) ?? {
        actionType: state.request.requestActiveScan
          ? "authorized_active_scan"
          : "high_risk_containment",
        summary: state.triageResult.summary,
        targetResource: state.request.iocs[0]?.value ?? state.request.title,
      };

      const created = await persistence.createPendingApproval({
        incidentId,
        actionType: primaryAction.actionType,
        actionSummary: primaryAction.summary,
        targetResource: primaryAction.targetResource,
        riskLevel: state.triageResult.severity,
        requestedBy: state.request.actorId ?? null,
        payload: {
          module: state.request.module,
          riskScore: state.triageResult.riskScore,
          verdict: state.triageResult.verdict,
        },
      });

      await persistence.updateIncidentAfterTriage({
        incidentId,
        status: "awaiting_approval",
        severity: state.triageResult.severity,
        summary: state.triageResult.summary,
        dataClassification: state.routeDecision.effectiveClassification,
      });

      return { approvalId: created.id };
    })
    .addNode("finalize_triage", async (state) => {
      if (!state.request || !state.triageResult || !state.routeDecision) {
        throw new Error("Incomplete state entering finalize node.");
      }

      if (state.request.incidentId) {
        await persistence.updateIncidentAfterTriage({
          incidentId: state.request.incidentId,
          status:
            state.triageResult.verdict === "benign" ? "investigating" : "triaging",
          severity: state.triageResult.severity,
          summary: state.triageResult.summary,
          dataClassification: state.routeDecision.effectiveClassification,
        });
      }

      return { approvalId: null };
    })
    .addNode("persist_audit_trail", async (state) => {
      if (!state.request || !state.triageResult || !state.routeDecision || !state.routedTarget) {
        throw new Error("Incomplete state entering audit trail persistence.");
      }

      await persistence.appendAuditLog({
        incidentId: state.request.incidentId ?? null,
        actorId: state.request.actorId ?? null,
        actorType: "agent",
        action: "ai_triage_completed",
        resourceType: "incident",
        resourceId: state.request.incidentId ?? null,
        dataClassification: state.routeDecision.effectiveClassification,
        modelProvider: state.routedTarget.provider,
        modelName: state.routedTarget.modelName,
        metadata: {
          module: state.request.module,
          verdict: state.triageResult.verdict,
          riskScore: state.triageResult.riskScore,
          escalatedFromPublic: state.routeDecision.escalatedFromPublic,
          fallbackUsed: state.fallbackUsed,
          fallbackReason: state.fallbackReason ?? null,
          approvalId: state.approvalId,
        },
      });

      workflowLogger.info(
        {
          incidentId: state.request.incidentId ?? null,
          module: state.request.module,
          classification: state.routeDecision.effectiveClassification,
          routedProvider: state.routedTarget.provider,
          routedModel: state.routedTarget.modelName,
          escalatedFromPublic: state.routeDecision.escalatedFromPublic,
          fallbackUsed: state.fallbackUsed,
          approvalId: state.approvalId,
        },
        "Security triage workflow completed and audited",
      );

      return {};
    })
    .addEdge(START, "validate_input")
    .addEdge("validate_input", "classify_and_guard")
    .addEdge("classify_and_guard", "enrich_context")
    .addEdge("enrich_context", "synthesize_triage")
    .addConditionalEdges(
      "synthesize_triage",
      (state) => {
        const needsApproval = Boolean(
          state.triageResult?.requiresHumanApproval ||
            (state.triageResult?.riskScore ?? 0) >= 70 ||
            state.request?.requestActiveScan,
        );
        return needsApproval ? "approval" : "finalize";
      },
      {
        approval: "create_approval_request",
        finalize: "finalize_triage",
      },
    )
    .addEdge("create_approval_request", "persist_audit_trail")
    .addEdge("finalize_triage", "persist_audit_trail")
    .addEdge("persist_audit_trail", END);

  return graph.compile();
}

export async function runSecurityTriageWorkflow(
  rawInput: unknown,
  deps: AgentWorkflowDeps = {},
): Promise<TriageWorkflowOutput> {
  const app = buildSecurityTriageGraph(deps);
  const finalState = await app.invoke({ rawInput });

  if (
    !finalState.request ||
    !finalState.routeDecision ||
    !finalState.routedTarget ||
    !finalState.triageResult
  ) {
    throw new Error("Security triage workflow finished without a complete result.");
  }

  return {
    incidentId: finalState.request.incidentId ?? null,
    effectiveClassification: finalState.routeDecision.effectiveClassification,
    escalatedFromPublic: finalState.routeDecision.escalatedFromPublic,
    routedProvider: finalState.routedTarget.provider,
    routedModel: finalState.routedTarget.modelName,
    fallbackUsed: finalState.fallbackUsed,
    fallbackReason: finalState.fallbackReason,
    osintFindings: finalState.osintFindings,
    triageResult: finalState.triageResult,
    approvalId: finalState.approvalId,
  };
}
