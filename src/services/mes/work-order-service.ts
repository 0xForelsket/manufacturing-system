import { Prisma, WorkOrderStatus } from "@prisma/client";

export interface WorkOrderListFilter {
  line: string;
  machineId?: string;
  status?: WorkOrderStatus;
}

export function buildWorkOrderListWhere(filter: WorkOrderListFilter): Prisma.WorkOrderWhereInput {
  return {
    line: filter.line,
    ...(filter.machineId ? { machineId: filter.machineId } : {}),
    ...(filter.status ? { status: filter.status } : {})
  };
}
