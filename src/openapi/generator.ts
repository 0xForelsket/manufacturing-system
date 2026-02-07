import { OpenApiGeneratorV31, OpenAPIRegistry, extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { loginBodySchema, logoutBodySchema, refreshBodySchema } from "../routes/auth.js";
import { querySchema as auditQuerySchema } from "../routes/audit.js";
import {
  skillAssignmentCreateBodySchema,
  skillAssignmentListQuerySchema,
  skillAssignmentStatusBodySchema,
  skillCreateBodySchema,
  skillListQuerySchema,
  skillMatrixQuerySchema
} from "../routes/skills.js";
import {
  dispatchBoardQuerySchema,
  exceptionEscalationListQuerySchema,
  exceptionEscalationPolicyQuerySchema,
  exceptionEscalationPolicyUpsertBodySchema,
  handoverCreateBodySchema,
  handoverCurrentQuerySchema,
  handoverEntryCreateBodySchema,
  handoverListQuerySchema,
  handoverParamsSchema,
  handoverSignoffBodySchema,
  handoverTemplateCreateBodySchema,
  handoverTemplateParamsSchema,
  handoverTemplateQuerySchema,
  handoverTemplateUpdateBodySchema,
  mesExceptionAcknowledgeBodySchema,
  mesExceptionBulkAcknowledgeBodySchema,
  mesExceptionBulkResolveBodySchema,
  mesExceptionCreateBodySchema,
  mesExceptionListQuerySchema,
  mesExceptionOwnerBodySchema,
  mesExceptionParamsSchema,
  mesExceptionResolveBodySchema,
  mesExceptionSnoozeBodySchema,
  mesKpiQuerySchema,
  plannerTemplateCreateBodySchema,
  plannerTemplateParamsSchema,
  plannerTemplateQuerySchema,
  plannerTemplateUpdateBodySchema,
  productionEventBodySchema,
  workOrderCreateBodySchema,
  workOrderListQuerySchema,
  workOrderParamsSchema,
  workOrderStatusBodySchema
} from "../routes/mes/schemas.js";
import {
  getParamsSchema as workInstructionParamsSchema,
  listQuerySchema as workInstructionListQuerySchema,
  publishBodySchema,
  signatureBodySchema,
  versionDiffQuerySchema,
  versionParamsSchema,
  versionsListQuerySchema
} from "../routes/work-instructions.js";

extendZodWithOpenApi(z);

const successObject = z.record(z.string(), z.any());
const listObject = z.object({
  items: z.array(z.record(z.string(), z.any()))
});

function jsonResponse(description: string, schema: z.ZodTypeAny = successObject) {
  return {
    description,
    content: {
      "application/json": {
        schema
      }
    }
  };
}

function pathWithJsonBody(schema: z.ZodTypeAny) {
  return {
    content: {
      "application/json": {
        schema
      }
    }
  };
}

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  registry.registerComponent("securitySchemes", "bearerAuth", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT"
  });
  const registerPath = (config: Parameters<OpenAPIRegistry["registerPath"]>[0]) => {
    const isPublicAuthPath = config.path.startsWith("/auth/");
    registry.registerPath({
      ...config,
      summary: config.summary ?? `${String(config.method).toUpperCase()} ${config.path}`,
      security: config.security ?? (isPublicAuthPath ? [] : [{ bearerAuth: [] }])
    });
  };

  registry.register("AuthLoginBody", loginBodySchema);
  registry.register("AuthRefreshBody", refreshBodySchema);
  registry.register("AuthLogoutBody", logoutBodySchema);
  registry.register("AuditQuery", auditQuerySchema);

  registry.register("WorkInstructionListQuery", workInstructionListQuerySchema);
  registry.register("WorkInstructionParams", workInstructionParamsSchema);
  registry.register("WorkInstructionVersionParams", versionParamsSchema);
  registry.register("WorkInstructionSignatureBody", signatureBodySchema);
  registry.register("WorkInstructionPublishBody", publishBodySchema);
  registry.register("WorkInstructionVersionsQuery", versionsListQuerySchema);
  registry.register("WorkInstructionVersionDiffQuery", versionDiffQuerySchema);

  registry.register("SkillListQuery", skillListQuerySchema);
  registry.register("SkillCreateBody", skillCreateBodySchema);
  registry.register("SkillAssignmentListQuery", skillAssignmentListQuerySchema);
  registry.register("SkillAssignmentCreateBody", skillAssignmentCreateBodySchema);
  registry.register("SkillAssignmentStatusBody", skillAssignmentStatusBodySchema);
  registry.register("SkillMatrixQuery", skillMatrixQuerySchema);

  registry.register("MesKpiQuery", mesKpiQuerySchema);
  registry.register("WorkOrderCreateBody", workOrderCreateBodySchema);
  registry.register("WorkOrderListQuery", workOrderListQuerySchema);
  registry.register("WorkOrderParams", workOrderParamsSchema);
  registry.register("WorkOrderStatusBody", workOrderStatusBodySchema);
  registry.register("ProductionEventBody", productionEventBodySchema);

  registry.register("MesExceptionCreateBody", mesExceptionCreateBodySchema);
  registry.register("MesExceptionListQuery", mesExceptionListQuerySchema);
  registry.register("MesExceptionParams", mesExceptionParamsSchema);
  registry.register("MesExceptionAcknowledgeBody", mesExceptionAcknowledgeBodySchema);
  registry.register("MesExceptionResolveBody", mesExceptionResolveBodySchema);
  registry.register("MesExceptionOwnerBody", mesExceptionOwnerBodySchema);
  registry.register("MesExceptionSnoozeBody", mesExceptionSnoozeBodySchema);
  registry.register("MesExceptionBulkAcknowledgeBody", mesExceptionBulkAcknowledgeBodySchema);
  registry.register("MesExceptionBulkResolveBody", mesExceptionBulkResolveBodySchema);
  registry.register("ExceptionEscalationPolicyQuery", exceptionEscalationPolicyQuerySchema);
  registry.register("ExceptionEscalationPolicyUpsertBody", exceptionEscalationPolicyUpsertBodySchema);
  registry.register("ExceptionEscalationListQuery", exceptionEscalationListQuerySchema);

  registry.register("DispatchBoardQuery", dispatchBoardQuerySchema);
  registry.register("PlannerTemplateQuery", plannerTemplateQuerySchema);
  registry.register("PlannerTemplateParams", plannerTemplateParamsSchema);
  registry.register("PlannerTemplateCreateBody", plannerTemplateCreateBodySchema);
  registry.register("PlannerTemplateUpdateBody", plannerTemplateUpdateBodySchema);

  registry.register("HandoverTemplateQuery", handoverTemplateQuerySchema);
  registry.register("HandoverTemplateParams", handoverTemplateParamsSchema);
  registry.register("HandoverTemplateCreateBody", handoverTemplateCreateBodySchema);
  registry.register("HandoverTemplateUpdateBody", handoverTemplateUpdateBodySchema);
  registry.register("HandoverCreateBody", handoverCreateBodySchema);
  registry.register("HandoverCurrentQuery", handoverCurrentQuerySchema);
  registry.register("HandoverListQuery", handoverListQuerySchema);
  registry.register("HandoverParams", handoverParamsSchema);
  registry.register("HandoverEntryCreateBody", handoverEntryCreateBodySchema);
  registry.register("HandoverSignoffBody", handoverSignoffBodySchema);

  registerPath({
    method: "post",
    path: "/auth/login",
    request: { body: pathWithJsonBody(loginBodySchema) },
    responses: { 200: jsonResponse("Login success") }
  });

  registerPath({
    method: "post",
    path: "/auth/refresh",
    request: { body: pathWithJsonBody(refreshBodySchema) },
    responses: { 200: jsonResponse("Token refresh success") }
  });

  registerPath({
    method: "post",
    path: "/auth/logout",
    request: { body: pathWithJsonBody(logoutBodySchema) },
    responses: { 204: { description: "Session revoked" } }
  });

  registerPath({
    method: "get",
    path: "/audit-events",
    request: { query: auditQuerySchema },
    responses: { 200: jsonResponse("Audit events", listObject) }
  });

  registerPath({
    method: "get",
    path: "/work-instructions",
    request: { query: workInstructionListQuerySchema },
    responses: { 200: jsonResponse("Instruction list", listObject) }
  });

  registerPath({
    method: "get",
    path: "/work-instructions/{instructionId}",
    request: { params: workInstructionParamsSchema },
    responses: { 200: jsonResponse("Instruction details") }
  });

  registerPath({
    method: "post",
    path: "/work-instructions/{instructionId}/signatures",
    request: {
      params: workInstructionParamsSchema,
      body: pathWithJsonBody(signatureBodySchema)
    },
    responses: { 201: jsonResponse("Signature captured") }
  });

  registerPath({
    method: "post",
    path: "/work-instructions/{instructionId}/publish",
    request: {
      params: workInstructionParamsSchema,
      body: pathWithJsonBody(publishBodySchema)
    },
    responses: { 201: jsonResponse("Instruction published") }
  });

  registerPath({
    method: "get",
    path: "/work-instructions/{instructionId}/versions",
    request: {
      params: workInstructionParamsSchema,
      query: versionsListQuerySchema
    },
    responses: { 200: jsonResponse("Instruction versions", listObject) }
  });

  registerPath({
    method: "get",
    path: "/work-instructions/{instructionId}/versions/{version}/diff",
    request: {
      params: versionParamsSchema,
      query: versionDiffQuerySchema
    },
    responses: { 200: jsonResponse("Instruction diff") }
  });

  registerPath({
    method: "get",
    path: "/skills",
    request: { query: skillListQuerySchema },
    responses: { 200: jsonResponse("Skills", listObject) }
  });

  registerPath({
    method: "post",
    path: "/skills",
    request: { body: pathWithJsonBody(skillCreateBodySchema) },
    responses: { 201: jsonResponse("Skill created") }
  });

  registerPath({
    method: "get",
    path: "/skills/assignments",
    request: { query: skillAssignmentListQuerySchema },
    responses: { 200: jsonResponse("Skill assignments", listObject) }
  });

  registerPath({
    method: "post",
    path: "/skills/assignments",
    request: { body: pathWithJsonBody(skillAssignmentCreateBodySchema) },
    responses: { 201: jsonResponse("Skill assignment created") }
  });

  registerPath({
    method: "patch",
    path: "/skills/assignments/{assignmentId}/status",
    request: {
      params: z.object({ assignmentId: z.string().min(1) }),
      body: pathWithJsonBody(skillAssignmentStatusBodySchema)
    },
    responses: { 200: jsonResponse("Skill assignment updated") }
  });

  registerPath({
    method: "get",
    path: "/skills/matrix",
    request: { query: skillMatrixQuerySchema },
    responses: { 200: jsonResponse("Skills matrix") }
  });

  registerPath({
    method: "get",
    path: "/mes/kpis",
    request: { query: mesKpiQuerySchema },
    responses: { 200: jsonResponse("MES KPIs") }
  });

  registerPath({
    method: "get",
    path: "/mes/work-orders",
    request: { query: workOrderListQuerySchema },
    responses: { 200: jsonResponse("Work orders", listObject) }
  });

  registerPath({
    method: "post",
    path: "/mes/work-orders",
    request: { body: pathWithJsonBody(workOrderCreateBodySchema) },
    responses: { 201: jsonResponse("Work order created") }
  });

  registerPath({
    method: "get",
    path: "/mes/work-orders/{workOrderId}",
    request: { params: workOrderParamsSchema },
    responses: { 200: jsonResponse("Work order details") }
  });

  registerPath({
    method: "patch",
    path: "/mes/work-orders/{workOrderId}/status",
    request: {
      params: workOrderParamsSchema,
      body: pathWithJsonBody(workOrderStatusBodySchema)
    },
    responses: { 200: jsonResponse("Work order updated") }
  });

  registerPath({
    method: "post",
    path: "/mes/work-orders/{workOrderId}/events",
    request: {
      params: workOrderParamsSchema,
      body: pathWithJsonBody(productionEventBodySchema)
    },
    responses: { 201: jsonResponse("Production event created") }
  });

  registerPath({
    method: "get",
    path: "/mes/exceptions",
    request: { query: mesExceptionListQuerySchema },
    responses: { 200: jsonResponse("MES exceptions", listObject) }
  });

  registerPath({
    method: "post",
    path: "/mes/exceptions",
    request: { body: pathWithJsonBody(mesExceptionCreateBodySchema) },
    responses: { 201: jsonResponse("MES exception created") }
  });

  registerPath({
    method: "patch",
    path: "/mes/exceptions/{exceptionId}/acknowledge",
    request: {
      params: mesExceptionParamsSchema,
      body: pathWithJsonBody(mesExceptionAcknowledgeBodySchema)
    },
    responses: { 200: jsonResponse("MES exception acknowledged") }
  });

  registerPath({
    method: "patch",
    path: "/mes/exceptions/{exceptionId}/resolve",
    request: {
      params: mesExceptionParamsSchema,
      body: pathWithJsonBody(mesExceptionResolveBodySchema)
    },
    responses: { 200: jsonResponse("MES exception resolved") }
  });

  registerPath({
    method: "patch",
    path: "/mes/exceptions/{exceptionId}/owner",
    request: {
      params: mesExceptionParamsSchema,
      body: pathWithJsonBody(mesExceptionOwnerBodySchema)
    },
    responses: { 200: jsonResponse("MES exception owner changed") }
  });

  registerPath({
    method: "patch",
    path: "/mes/exceptions/{exceptionId}/snooze",
    request: {
      params: mesExceptionParamsSchema,
      body: pathWithJsonBody(mesExceptionSnoozeBodySchema)
    },
    responses: { 200: jsonResponse("MES exception snoozed") }
  });

  registerPath({
    method: "post",
    path: "/mes/exceptions/bulk/acknowledge",
    request: { body: pathWithJsonBody(mesExceptionBulkAcknowledgeBodySchema) },
    responses: { 200: jsonResponse("Bulk acknowledge results") }
  });

  registerPath({
    method: "post",
    path: "/mes/exceptions/bulk/resolve",
    request: { body: pathWithJsonBody(mesExceptionBulkResolveBodySchema) },
    responses: { 200: jsonResponse("Bulk resolve results") }
  });

  registerPath({
    method: "get",
    path: "/mes/exception-escalation-policy",
    request: { query: exceptionEscalationPolicyQuerySchema },
    responses: { 200: jsonResponse("Escalation policy") }
  });

  registerPath({
    method: "put",
    path: "/mes/exception-escalation-policy",
    request: { body: pathWithJsonBody(exceptionEscalationPolicyUpsertBodySchema) },
    responses: { 200: jsonResponse("Escalation policy updated") }
  });

  registerPath({
    method: "get",
    path: "/mes/exceptions/escalations",
    request: { query: exceptionEscalationListQuerySchema },
    responses: { 200: jsonResponse("Escalation events", listObject) }
  });

  registerPath({
    method: "get",
    path: "/mes/dispatch/board",
    request: { query: dispatchBoardQuerySchema },
    responses: { 200: jsonResponse("Dispatch board") }
  });

  registerPath({
    method: "get",
    path: "/mes/planner/templates",
    request: { query: plannerTemplateQuerySchema },
    responses: { 200: jsonResponse("Planner templates", listObject) }
  });

  registerPath({
    method: "post",
    path: "/mes/planner/templates",
    request: { body: pathWithJsonBody(plannerTemplateCreateBodySchema) },
    responses: { 201: jsonResponse("Planner template created") }
  });

  registerPath({
    method: "patch",
    path: "/mes/planner/templates/{templateId}",
    request: {
      params: plannerTemplateParamsSchema,
      body: pathWithJsonBody(plannerTemplateUpdateBodySchema)
    },
    responses: { 200: jsonResponse("Planner template updated") }
  });

  registerPath({
    method: "delete",
    path: "/mes/planner/templates/{templateId}",
    request: { params: plannerTemplateParamsSchema },
    responses: { 204: { description: "Planner template deleted" } }
  });

  registerPath({
    method: "get",
    path: "/mes/handovers/templates",
    request: { query: handoverTemplateQuerySchema },
    responses: { 200: jsonResponse("Handover templates", listObject) }
  });

  registerPath({
    method: "post",
    path: "/mes/handovers/templates",
    request: { body: pathWithJsonBody(handoverTemplateCreateBodySchema) },
    responses: { 201: jsonResponse("Handover template created") }
  });

  registerPath({
    method: "patch",
    path: "/mes/handovers/templates/{templateId}",
    request: {
      params: handoverTemplateParamsSchema,
      body: pathWithJsonBody(handoverTemplateUpdateBodySchema)
    },
    responses: { 200: jsonResponse("Handover template updated") }
  });

  registerPath({
    method: "delete",
    path: "/mes/handovers/templates/{templateId}",
    request: { params: handoverTemplateParamsSchema },
    responses: { 204: { description: "Handover template deleted" } }
  });

  registerPath({
    method: "post",
    path: "/mes/handovers",
    request: { body: pathWithJsonBody(handoverCreateBodySchema) },
    responses: { 201: jsonResponse("Handover created") }
  });

  registerPath({
    method: "get",
    path: "/mes/handovers/current",
    request: { query: handoverCurrentQuerySchema },
    responses: { 200: jsonResponse("Current handover") }
  });

  registerPath({
    method: "get",
    path: "/mes/handovers",
    request: { query: handoverListQuerySchema },
    responses: { 200: jsonResponse("Handover list", listObject) }
  });

  registerPath({
    method: "get",
    path: "/mes/handovers/{handoverId}",
    request: { params: handoverParamsSchema },
    responses: { 200: jsonResponse("Handover details") }
  });

  registerPath({
    method: "post",
    path: "/mes/handovers/{handoverId}/entries",
    request: {
      params: handoverParamsSchema,
      body: pathWithJsonBody(handoverEntryCreateBodySchema)
    },
    responses: { 201: jsonResponse("Handover entry created") }
  });

  registerPath({
    method: "post",
    path: "/mes/handovers/{handoverId}/signoff",
    request: {
      params: handoverParamsSchema,
      body: pathWithJsonBody(handoverSignoffBodySchema)
    },
    responses: { 200: jsonResponse("Handover signed off") }
  });

  const generator = new OpenApiGeneratorV31(registry.definitions);

  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Standalone MES + Training API",
      version: "0.1.0"
    },
    servers: [{ url: "/api/v1" }],
    security: [{ bearerAuth: [] }]
  });
}
